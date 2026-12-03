// Centraliza regras de cargos, etapas do fluxo de SS/Notas e cálculo financeiro D+15

export const WORKFLOW_STEPS = [
  {
    key: 'em_servico',
    label: 'Em Serviço',
    shortLabel: 'Em Serviço',
    icon: '🔧',
    colorType: 'primary',
  },
  {
    key: 'finalizado_aguardando_liberacao',
    label: 'Finalizado (Aguardando Liberação)',
    shortLabel: 'Aguard. Liberação',
    icon: '⏳',
    colorType: 'warning',
  },
  {
    key: 'liberado_faturamento',
    label: 'Liberado para Faturamento',
    shortLabel: 'Liberado p/ NF',
    icon: '✅',
    colorType: 'accent',
  },
  {
    key: 'com_contador',
    label: 'Em Faturamento / Com Contador',
    shortLabel: 'Com Contador',
    icon: '👨‍💼',
    colorType: 'primary',
  },
  {
    key: 'nota_emitida',
    label: 'Nota Emitida (Aguardando Envio)',
    shortLabel: 'NF Emitida',
    icon: '📄',
    colorType: 'success',
  },
  {
    key: 'concluido_enviado',
    label: 'Concluído / Enviado',
    shortLabel: 'Concluído',
    icon: '🚀',
    colorType: 'success',
  },
];

export const ROLES_META = {
  admin: {
    key: 'admin',
    label: 'Administrador (Sistema)',
    badge: '⚙️ Administrador (App/Site)',
    description: 'Criador do sistema: gestão técnica, equipe, permissões de certificado e suporte total.',
  },
  owner: {
    key: 'owner',
    label: 'Dono / Resp. da Empresa',
    badge: '👑 Dono / Resp. Empresa',
    description: 'Responsável da empresa: vê Financeiro (D+15), Gastos, Certificado Digital e toda a operação.',
  },
  fiscal: {
    key: 'fiscal',
    label: 'Responsável Fiscal',
    badge: '🧾 Resp. Fiscal',
    description: 'Conferência e envio final de Notas Fiscais e Portal DANFE (sem acesso a Gastos privados).',
  },
  manager: {
    key: 'manager',
    label: 'Chefe da Reforma',
    badge: '🔨 Chefe da Reforma',
    description: 'Cadastra SS, fotos do caminhão, valores e libera emissão de nota fiscal.',
  },
  assistant: {
    key: 'assistant',
    label: 'Assistente da Reforma',
    badge: '📋 Assistente',
    description: 'Auxilia no cadastro de SS, fotos e avança até liberação de faturamento.',
  },
  accountant: {
    key: 'accountant',
    label: 'Contador (Escritório)',
    badge: '👨‍💼 Contador',
    description: 'Acessa serviços liberados para emitir DANFE e anexa/substitui a Nota Fiscal.',
  },
};

export const ALLOWED_WORKFLOW_BY_ROLE = {
  admin: [
    'em_servico',
    'finalizado_aguardando_liberacao',
    'liberado_faturamento',
    'com_contador',
    'nota_emitida',
    'concluido_enviado',
  ],
  owner: [
    'em_servico',
    'finalizado_aguardando_liberacao',
    'liberado_faturamento',
    'com_contador',
    'nota_emitida',
    'concluido_enviado',
  ],
  manager: [
    'em_servico',
    'finalizado_aguardando_liberacao',
    'liberado_faturamento',
  ],
  assistant: [
    'em_servico',
    'finalizado_aguardando_liberacao',
    'liberado_faturamento',
  ],
  accountant: ['com_contador', 'nota_emitida'],
  fiscal: ['liberado_faturamento', 'nota_emitida', 'concluido_enviado'],
};

export function canUserSetWorkflow(role, stageKey) {
  const allowed = ALLOWED_WORKFLOW_BY_ROLE[role] || [];
  return allowed.includes(stageKey);
}

export function getAllowedWorkflowSteps(role) {
  const allowed = ALLOWED_WORKFLOW_BY_ROLE[role] || [];
  return WORKFLOW_STEPS.filter((s) => allowed.includes(s.key));
}

export function normalizeWorkflowKey(service) {
  if (!service) return 'em_servico';
  const valid = WORKFLOW_STEPS.map((s) => s.key);
  if (service.workflowStatus && valid.includes(service.workflowStatus)) {
    return service.workflowStatus;
  }
  return service.nfEmitida ? 'nota_emitida' : 'em_servico';
}

export function getWorkflowMeta(service) {
  const key = normalizeWorkflowKey(service);
  return WORKFLOW_STEPS.find((s) => s.key === key) || WORKFLOW_STEPS[0];
}

export function canUploadInvoice(role) {
  return ['admin', 'owner', 'accountant', 'fiscal'].includes(role);
}

export function canRemoveInvoice(role, service) {
  if (['admin', 'owner', 'fiscal'].includes(role)) return true;
  if (role === 'accountant') {
    const wf = normalizeWorkflowKey(service);
    return wf !== 'concluido_enviado' && service?.pagamentoStatus !== 'recebido';
  }
  return false;
}

// Cálculo da regra financeira: Notas emitidas caem na conta 15 dias após a emissão (D+15)
export function computeReceivableD15(service, defaultDays = 15) {
  const DAY_MS = 24 * 60 * 60 * 1000;
  if (!service || !service.nfEmitida) {
    return {
      state: 'aguardando_nf',
      label: 'Aguardando Emissão da NF',
      daysRemaining: null,
      dueDate: null,
      emissionDate: null,
    };
  }

  const emissionRaw =
    service.dataEmissaoNf ||
    (Array.isArray(service.notasFiscais) && service.notasFiscais[0]?.enviadoEm) ||
    service.data;
  const emissionDate = emissionRaw ? new Date(emissionRaw) : new Date();
  const dueDate = service.dataPrevisaoRecebimento
    ? new Date(service.dataPrevisaoRecebimento)
    : new Date(emissionDate.getTime() + defaultDays * DAY_MS);

  if (service.pagamentoStatus === 'recebido' || service.dataRecebimento) {
    const paidDate = service.dataRecebimento ? new Date(service.dataRecebimento) : dueDate;
    return {
      state: 'recebido',
      label: `Creditado em Conta (${paidDate.toLocaleDateString('pt-BR')})`,
      daysRemaining: 0,
      dueDate,
      emissionDate,
      paidDate,
    };
  }

  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const dueStart = new Date(dueDate);
  dueStart.setHours(0, 0, 0, 0);

  const diffDays = Math.ceil((dueStart.getTime() - todayStart.getTime()) / DAY_MS);

  if (diffDays <= 0) {
    return {
      state: 'prazo_atingido',
      label:
        diffDays === 0
          ? `Cai hoje na conta! (${dueDate.toLocaleDateString('pt-BR')})`
          : `Prazo D+15 vencido há ${Math.abs(diffDays)}d (${dueDate.toLocaleDateString('pt-BR')})`,
      daysRemaining: diffDays,
      dueDate,
      emissionDate,
    };
  }

  return {
    state: 'em_prazo',
    label: `Cai em ${diffDays} dia(s) • ${dueDate.toLocaleDateString('pt-BR')} (D+15)`,
    daysRemaining: diffDays,
    dueDate,
    emissionDate,
  };
}
