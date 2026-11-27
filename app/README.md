# KRR Reparações

Aplicativo mobile para gerenciamento de serviços de reparação automotiva.

## Funcionalidades

- Dashboard com valor total dos serviços
- Listagem de serviços agrupados por mês
- Adição de novos serviços
- Edição de status dos serviços
- Geração de relatórios mensais (com suporte a download direto na Web e compartilhamento nativo no celular)
- Armazenamento local dos dados (`AsyncStorage` / `localStorage` na Web)

## Como Executar

### 🌐 1. Modo Web (Navegador)
Para visualizar e testar rapidamente as telas e funcionalidades no navegador:
```bash
npm run web
```
Acesse [http://localhost:3000](http://localhost:3000) no seu navegador.

### 🤖 2. Modo Nativo Android
Para rodar no celular ou emulador Android:
```bash
# Terminal 1: Iniciar o Metro
npm start

# Terminal 2: Compilar e instalar no dispositivo Android
npm run android
```

## Estrutura do App

```text
app/
├── android/          # Projeto nativo Android
├── assets/           # Ícones e splash screen
├── public/           # Template HTML para execução Web
│   └── index.html
├── src/
│   ├── screens/
│   │   ├── Dashboard.js
│   │   ├── AddService.js
│   │   └── EditService.js
│   ├── shims/        # Mocks para compatibilidade de módulos nativos na Web
│   │   ├── react-native-fs.js
│   │   └── react-native-share.js
│   └── utils/
│       └── storage.js
├── App.js            # Navegação e rotas principais
├── app.json          # Configurações do app
├── babel.config.js   # Configuração do Babel para React Native
├── index.js          # Ponto de entrada nativo (Android/iOS)
├── index.web.js      # Ponto de entrada Web
├── metro.config.js   # Configuração do Metro Bundler
├── package.json      # Dependências e scripts
└── webpack.config.js # Configuração do Webpack para modo Web
```

## Tecnologias Utilizadas

- React (18.2.0)
- React Native (0.73.6)
- React Native for Web (0.19.10)
- Webpack (5.x) & Babel
- AsyncStorage (@react-native-async-storage/async-storage)
- React Navigation v6 (@react-navigation/native-stack)
