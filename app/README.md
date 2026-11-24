# KRR Reparações

Aplicativo mobile para gerenciamento de serviços de reparação automotiva.

## Funcionalidades

- Dashboard com valor total dos serviços
- Listagem de serviços agrupados por mês
- Adição de novos serviços
- Edição de status dos serviços
- Geração de relatórios mensais
- Armazenamento local dos dados

## Requisitos

- Node.js (versão 18 ou superior)
- npm ou yarn
- Android Studio e SDK Android configurado

## Instalação e Execução

1. Instale as dependências:
```bash
npm install
```

2. Inicie o servidor Metro:
```bash
npm start
```

3. Em outro terminal, execute no Android:
```bash
npm run android
```

## Estrutura do App

```text
app/
├── android/          # Projeto nativo Android
├── assets/           # Ícones e splash screen
├── src/
│   ├── screens/
│   │   ├── Dashboard.js
│   │   ├── AddService.js
│   │   └── EditService.js
│   └── utils/
│       └── storage.js
├── App.js            # Navegação e rotas principais
├── app.json          # Configurações do app
├── babel.config.js   # Configuração do Babel
├── index.js          # Ponto de entrada
├── metro.config.js   # Configuração do Metro Bundler
└── package.json
```

## Tecnologias Utilizadas

- React (18.2.0)
- React Native (0.73.6)
- AsyncStorage (@react-native-async-storage/async-storage)
- React Navigation v6 (@react-navigation/native-stack)
- react-native-fs
- react-native-share
- react-native-vector-icons
