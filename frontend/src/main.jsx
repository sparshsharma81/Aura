import React from 'react';
import ReactDOM from 'react-dom/client';
import { QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from 'next-themes';
import { Provider } from 'react-redux';
import { persistStore } from 'redux-persist';
import { PersistGate } from 'redux-persist/integration/react';

import App from './App.jsx';
import SecurityCodeProvider from './components/SecurityCodeProvider.jsx';
import { Toaster } from './components/ui/sonner.jsx';
import './index.css';
import { setupApiInterceptors } from './lib/api.js';
import { queryClient } from './lib/queryClient.js';
import store from './redux/store.js';

setupApiInterceptors(store);
const persistor = persistStore(store);

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ThemeProvider
      attribute="class"
      defaultTheme="system"
      enableSystem
      storageKey="aura-theme"
      disableTransitionOnChange
    >
      <Provider store={store}>
        <QueryClientProvider client={queryClient}>
          <PersistGate loading={null} persistor={persistor}>
            <SecurityCodeProvider>
              <App />
            </SecurityCodeProvider>
            <Toaster position="top-center" />
          </PersistGate>
        </QueryClientProvider>
      </Provider>
    </ThemeProvider>
  </React.StrictMode>,
);
