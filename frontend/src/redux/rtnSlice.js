import { createSlice } from '@reduxjs/toolkit';

/** Real-time notification state (the list itself lives on the Notifications page). */
const rtnSlice = createSlice({
  name: 'realTimeNotification',
  initialState: {
    unreadCount: 0,
    // Bumped on every live notification so an open Notifications page can refresh.
    lastReceivedAt: 0,
  },
  reducers: {
    setUnreadCount: (state, action) => {
      state.unreadCount = Math.max(0, Number(action.payload) || 0);
    },
    notificationReceived: (state) => {
      state.unreadCount += 1;
      state.lastReceivedAt = Date.now();
    },
  },
});

export const { setUnreadCount, notificationReceived } = rtnSlice.actions;
export default rtnSlice.reducer;
