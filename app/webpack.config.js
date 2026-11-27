const path = require('path');
const HtmlWebpackPlugin = require('html-webpack-plugin');

const appDirectory = path.resolve(__dirname);

module.exports = {
  entry: path.resolve(appDirectory, 'index.web.js'),
  output: {
    path: path.resolve(appDirectory, 'dist'),
    filename: 'bundle.web.js',
    publicPath: '/',
  },
  mode: 'development',
  devServer: {
    port: 3000,
    historyApiFallback: true,
    hot: true,
    open: false,
    static: {
      directory: path.resolve(appDirectory, 'public'),
    },
    setupMiddlewares: (middlewares, devServer) => {
      if (devServer && devServer.app) {
        const { createApiApp } = require('./server/app');
        const apiApp = createApiApp();
        devServer.app.use(apiApp);
      }
      return middlewares;
    },
  },
  module: {
    rules: [
      {
        test: /\.(js|jsx|ts|tsx)$/,
        exclude: /node_modules[/\\](?!(@react-navigation|react-native-screens|react-native-safe-area-context|@react-native-async-storage)[/\\])/,
        use: {
          loader: 'babel-loader',
          options: {
            configFile: false,
            babelrc: false,
            presets: [
              ['@babel/preset-env', { targets: { browsers: ['last 2 versions'] } }],
              ['@babel/preset-react', { runtime: 'automatic' }],
            ],
            plugins: ['react-native-web'],
          },
        },
      },
      {
        test: /\.(png|jpe?g|gif|svg)$/i,
        type: 'asset/resource',
      },
    ],
  },
  resolve: {
    alias: {
      'react-native$': 'react-native-web',
      'react-native-fs': path.resolve(appDirectory, 'src/shims/react-native-fs.js'),
      'react-native-share': path.resolve(appDirectory, 'src/shims/react-native-share.js'),
      'react-native-image-picker': path.resolve(
        appDirectory,
        'src/shims/react-native-image-picker.js'
      ),
    },
    extensions: ['.web.js', '.js', '.jsx', '.json'],
  },
  plugins: [
    new HtmlWebpackPlugin({
      template: path.resolve(appDirectory, 'public/index.html'),
    }),
  ],
};
