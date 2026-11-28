import { combineReducers, configureStore } from '@reduxjs/toolkit';
import { FLUSH, PAUSE, PERSIST, persistReducer, PURGE, REGISTER, REHYDRATE } from 'redux-persist';
import storage from 'redux-persist/lib/storage';

import authSlice from './authSlice.js';
import chatSlice from './chatSlice.js';
import postSlice from './postSlice.js';
import rtnSlice from './rtnSlice.js';
import socketSlice from './socketSlice.js';

// Slices that must never be written to localStorage:
// - socketio holds a live Socket.IO instance (not serializable; a rehydrated copy
//   is a plain object without .on/.close and crashes the app)
// - chat holds online users and messages, which are only meaningful for the current session
const NON_PERSISTED_SLICES = ['socketio', 'chat'];

const persistConfig = {
  key: 'root',
  version: 2,
  storage,
  blacklist: NON_PERSISTED_SLICES,
  // Strip slices saved by older versions of the app before they are rehydrated.
  migrate: (state) => {
    if (!state) return Promise.resolve(state);
    const cleaned = { ...state };
    NON_PERSISTED_SLICES.forEach((key) => delete cleaned[key]);
    return Promise.resolve(cleaned);
  },
};

const rootReducer = combineReducers({
  auth: authSlice,
  post: postSlice,
  socketio: socketSlice,
  chat: chatSlice,
  realTimeNotification: rtnSlice,
});

const store = configureStore({
  reducer: persistReducer(persistConfig, rootReducer),
  middleware: (getDefaultMiddleware) =>
    getDefaultMiddleware({
      serializableCheck: {
        ignoredActions: [FLUSH, REHYDRATE, PAUSE, PERSIST, PURGE, REGISTER, 'socketio/setSocket'],
        ignoredPaths: ['socketio.socket'],
      },
    }),
});

export default store;
