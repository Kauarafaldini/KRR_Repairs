/**
 * Parser especializado para leitura de Solicitação de Serviço (SS) / Ordem de Serviço
 * Otimizado para folhas de concessionária Volvo (ex: FH (4) 00887527 RDZ5C77 / Número SS 3396680)
 * e ordens de serviço automotivas em geral.
 */

const VOLVO_COMPONENT_PREFIXES = /^(RSS|RTS|RTH|AT2|ATO|VT2|D11|D12|D13|D16|9BV|CEP|CGC|CPF|KM\d)/i;

function normalizeDigits(str) {
  return String(str || '')
    .replace(/[OoQq]/g, '0')
    .replace(/[Il|]/g, '1')
    .replace(/[^\d]/g, '');
}

function cleanPlateCandidate(raw) {
  const compact = String(raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  if (compact.length !== 7) return null;
  if (VOLVO_COMPONENT_PREFIXES.test(compact)) return null;

  const letters = compact.slice(0, 3);
  if (!/^[A-Z]{3}$/.test(letters)) return null;

  const digitFix = (ch) =>
    ch === 'O' || ch === 'Q'
      ? '0'
      : ch === 'I' || ch === 'L'
      ? '1'
      : ch === 'Z'
      ? '2'
      : ch === 'S'
      ? '5'
      : ch === 'B'
      ? '8'
      : ch;

  const p4 = digitFix(compact[3]);
  const p5 = compact[4];
  const p6 = digitFix(compact[5]);
  const p7 = digitFix(compact[6]);

  if (!/^\d$/.test(p4) || !/^[A-Z0-9]$/.test(p5) || !/^\d$/.test(p6) || !/^\d$/.test(p7)) {
    return null;
  }

  return `${letters}${p4}${p5}${p6}${p7}`;
}

function parseSolicitacaoServico(rawText) {
  const text = String(rawText || '');
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  let ss = '';
  let chassi = '';
  let placa = '';
  let modelo = '';
  let vin = '';
  let cliente = '';
  let cnpjCliente = '';
  let descricao = '';

  // 1. Extrair VIN (ex: 9BVRG20FXME887527)
  const vinLabelMatch = text.match(/\bVIN\b\s*[:.\-|]?\s*([A-Z0-9]{14,18})/i);
  const volvoVinMatch = text.match(/\b(9BV[A-Z0-9]{14})\b/i);
  if (volvoVinMatch) {
    vin = volvoVinMatch[1].toUpperCase();
  } else if (vinLabelMatch) {
    vin = vinLabelMatch[1].toUpperCase();
  }

  // 2. Extrair Número SS (ex: Número SS 3396680)
  const ssPatterns = [
    /N[úu]?m(?:ero|\.?)\s*(?:da\s*)?(?:SS|S5|55|5S|OS)\s*[:.\-|]?\s*([0-9OIl]{5,10})/i,
    /\b(?:SS|N[ºo°]\s*SS|Ordem\s*de\s*Servi[çc]o)\s*[:.\-|]\s*([0-9OIl]{5,10})/i,
    /\b(?:N[úu]?mero\s*S[S5])\s+([0-9OIl]{5,10})/i,
  ];

  for (const pattern of ssPatterns) {
    const m = text.match(pattern);
    if (m && m[1]) {
      const digits = normalizeDigits(m[1]);
      if (digits.length >= 5 && digits.length <= 10) {
        ss = digits;
        break;
      }
    }
  }

  // Caso Número SS tenha quebrado linha ou ficado separado na tabela direita
  if (!ss) {
    for (let i = 0; i < Math.min(lines.length, 25); i++) {
      const line = lines[i];
      if (/N[úu]?m.*?(?:SS|S5|55)/i.test(line)) {
        const nums = line.match(/\b\d{6,9}\b/);
        if (nums) {
          ss = nums[0];
          break;
        }
        if (lines[i + 1]) {
          const nextNums = lines[i + 1].match(/\b\d{6,9}\b/);
          if (nextNums) {
            ss = nextNums[0];
            break;
          }
        }
      }
    }
  }

  // 3. Analisar cabeçalho da folha (SOLICITAÇÃO DE SERVIÇO -> FH (4) 00887527 RDZ5C77)
  const topLines = lines.slice(0, 35);
  for (const line of topLines) {
    // Modelo Volvo no topo (FH (4), FM, FMX, VM)
    if (!modelo) {
      const modMatch = line.match(/\b((?:FH|FMX|FM|VM)(?:\s*\(\d+\)|\s+\d{2,3})?)(?=\s|$)/i);
      if (modMatch) {
        modelo = modMatch[1].toUpperCase().replace(/\s+/g, ' ').trim();
      }
    }

    // Procurar linha com Chassi curto (8 dígitos ex: 00887527) + Placa (ex: RDZ5C77)
    const headerCombo = line.match(
      /\b([0O]{1,4}[0-9OIl]{4,7}|\d{7,8})\b[\s\-|]+([A-Z]{3}[-\s]?[A-Z0-9]{4})\b/i
    );
    if (headerCombo) {
      const candChassi = normalizeDigits(headerCombo[1]);
      const candPlate = cleanPlateCandidate(headerCombo[2]);
      if (candChassi.length >= 6 && candChassi.length <= 8 && !chassi) {
        chassi = candChassi.padStart(8, '0');
      }
      if (candPlate && !placa) {
        placa = candPlate;
      }
    }
  }

  // 4. Se ainda não achou Chassi no combo, procurar próximo ao modelo ou no topo, e cruzar com o VIN
  if (!chassi) {
    for (const line of topLines) {
      if (/CEP|887\d{5}|CGC|CNPJ|Cliente|Contrato/i.test(line)) continue;
      const eightDigit = line.match(/\b(00[0-9OIl]{6})\b/);
      if (eightDigit) {
        chassi = normalizeDigits(eightDigit[1]);
        break;
      }
    }
  }

  // Validação de contingência com o VIN (somente se o cabeçalho não forneceu o chassi)
  if (!chassi && vin && vin.length >= 15) {
    const vinSerial6 = normalizeDigits(vin.slice(-6));
    if (vinSerial6.length === 6) {
      chassi = vinSerial6.padStart(8, '0');
    }
  }

  // Fallback explícito "Chassi: ..."
  if (!chassi) {
    const chassiExplicit = text.match(/Chassi\s*[:.\-|]?\s*([A-Z0-9]{6,17})/i);
    if (chassiExplicit) {
      chassi = chassiExplicit[1].toUpperCase().trim();
    }
  }

  // 5. Extrair Placa se não pegou no combo do topo
  if (!placa) {
    // Priorizar as primeiras 10 linhas (evitando Eixo Tras. RSS1360 que fica mais abaixo)
    const searchPool = [...topLines, ...lines.slice(12, 28)];
    for (const line of searchPool) {
      if (/Eixo|Motor|Cambio|Câmbio|VIN|Contrato/i.test(line)) continue;
      const tokens = line.match(/\b[A-Z]{3}[-\s]?[A-Z0-9]{4}\b/gi) || [];
      for (const tok of tokens) {
        const validPlate = cleanPlateCandidate(tok);
        if (validPlate) {
          placa = validPlate;
          break;
        }
      }
      if (placa) break;
    }
  }

  // 6. Extrair CNPJ / CGC do Cliente (tolera vírgula ou ponto do OCR)
  const cnpjMatch = text.match(/\b(\d{2}[.,]\d{3}[.,]\d{3}\/\d{4}-\d{2})\b/);
  if (cnpjMatch) {
    cnpjCliente = cnpjMatch[1].replace(/,/g, '.');
  }

  // 7. Extrair Nome do Cliente (ex: DIOGO BRAMBILA LTDA)
  for (const line of lines) {
    if (/^===/i.test(line)) continue;
    if (
      /\b(LTDA|EIRELI|S\/A|S\.A\.|TRANSPORTES|TRANSPORTADORA|LOGISTICA|LOGÍSTICA|COMERCIO|COMÉRCIO)\b/i.test(
        line
      )
    ) {
      cliente = line
        .replace(/N[úu]?mero\s*SS.*$/i, '')
        .replace(/\bj?oss\s*\d+.*$/i, '')
        .replace(/\s{2,}.*$/, '')
        .trim();
      if (cliente.length > 4) break;
    }
  }

  // 8. Extrair resumo da operação/descrição se presente
  const descItems = [];
  for (const line of lines) {
    const opMatch = line.match(/^\d{4}\s*[|\s]\s*\d{3,7}\s*[|\s]\s*([A-Za-zÀ-ÿ0-9\s\-.,/]+)/);
    if (opMatch && opMatch[1]) {
      const cleaned = opMatch[1].split('|')[0].trim();
      if (cleaned && cleaned.length > 3) {
        descItems.push(cleaned);
      }
    }
  }
  if (descItems.length > 0) {
    descricao = descItems.join('; ');
  }

  const confidence =
    (chassi ? 45 : 0) + (ss ? 40 : 0) + (placa ? 10 : 0) + (vin || cliente ? 5 : 0);

  return {
    ss,
    ordem: ss,
    chassi,
    placa,
    modelo,
    vin,
    cliente,
    cnpjCliente,
    descricao,
    confidence,
  };
}

module.exports = {
  parseSolicitacaoServico,
  cleanPlateCandidate,
};
