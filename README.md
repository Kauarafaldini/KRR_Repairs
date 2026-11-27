# KRR Repairs

Repositório oficial da **KRR Reparações** contendo o **Aplicativo & Portal Contábil** (`app/`) e o **Site Institucional** (`site/`).

## Estrutura de Pastas

```text
KRR_Repairs/
├── app/       # Aplicativo Mobile/Web + API Node.js/MongoDB + Portal do Contador
└── site/      # Site institucional (HTML, CSS e JavaScript)
```

---

## 📱 Aplicativo & Portal Contábil (`app/`)

Sistema completo em React Native (Android & Web) com:
- **Tema Escuro e Tema Claro** (alternável no topo de todas as telas).
- **Leitura automática de Ordem de Serviço (SS) por Foto (OCR):** Extrai **Chassi**, **Número SS**, **Placa**, **Modelo** e **Cliente** direto da foto da folha da Solicitação de Serviço e já adiciona o serviço permitindo definir o valor depois.
- **Autenticação por Perfil:**
  - **Administrador:** Gerencia serviços, valores, cria acessos para o contador e envia o Certificado Digital (`.pfx`/`.p12`).
  - **Contador:** Acessa o **Relatório Financeiro** para copiar a discriminação dos serviços, exportar planilha Excel (CSV), baixar o Certificado Digital e emitir a **DANFE de Serviço (NFS-e)**.
- **Banco de Dados MongoDB:** Modelos Mongoose (`User`, `Service`, `Certificate`) prontos em `app/server/models/`.

### Configuração de Acesso:
- As credenciais de acesso do administrador e segredos de ambiente são configuradas de forma segura diretamente no arquivo `app/.env` (não versionado).

### 🌐 Como iniciar na Web (Frontend + API integrada):
```bash
cd app
npm run web
```
Acesse no navegador: **[http://localhost:3000](http://localhost:3000)**

### 🗄️ Como conectar seu MongoDB:
1. Abra o arquivo [`app/.env`](app/.env).
2. Configure sua string de conexão na variável `MONGODB_URI`:
   ```env
   MONGODB_URI=mongodb+srv://<USUARIO>:<SENHA>@<CLUSTER>.mongodb.net/krr_reparacoes?retryWrites=true&w=majority
   ```
3. Reinicie o servidor (`npm run web` ou `npm run server`). Enquanto `MONGODB_URI` estiver vazia, o sistema opera automaticamente em banco local seguro.

---

## 🌐 Site Institucional (`site/`)

Landing page da KRR Reparações localizada em [`site/index.html`](site/index.html).
