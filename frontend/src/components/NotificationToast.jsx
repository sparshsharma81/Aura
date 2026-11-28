import { useEffect } from 'react';
import { useSelector } from 'react-redux';
import { toast } from 'sonner';

/** Shows a toast for every real-time notification (likes, comments, follows). Renders nothing. */
const NotificationToast = () => {
  const { socket } = useSelector((store) => store.socketio);

  useEffect(() => {
    if (!socket) return;

    const handleNotification = (notification) => {
      toast(notification.message, {
        description: notification.userDetails?.username
          ? `From ${notification.userDetails.username}`
          : undefined,
      });
    };

    socket.on('notification', handleNotification);
    return () => {
      socket.off('notification', handleNotification);
    };
  }, [socket]);

  return null;
};

export default NotificationToast;
