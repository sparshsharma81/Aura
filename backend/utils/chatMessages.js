import { Conversation } from '../models/conversation.model.js';
import { Message } from '../models/message.model.js';
import { User } from '../models/user.model.js';
import { emitToUser } from '../socket/socket.js';

/**
 * Saves a direct message, files it in the conversation, and delivers it in
 * real time to both people (all of their open tabs). Used for normal
 * messages, story replies and call logs.
 */
export const createMessage = async ({ senderId, receiverId, notifyReceiver = true, ...fields }) => {
  const newMessage = await Message.create({ senderId, receiverId, ...fields });

  const existing = await Conversation.findOne({ participants: { $all: [senderId, receiverId] } }).select(
    '_id',
  );
  const conversation = existing
    ? await Conversation.findByIdAndUpdate(
        existing._id,
        { $push: { messages: newMessage._id }, $set: { lastMessage: newMessage._id } },
        { new: true },
      )
    : await Conversation.create({
        participants: [senderId, receiverId],
        messages: [newMessage._id],
        lastMessage: newMessage._id,
      });

  const payload = newMessage.toObject();
  emitToUser(receiverId, 'newMessage', payload);
  emitToUser(senderId, 'newMessage', payload);

  if (notifyReceiver) {
    const sender = await User.findById(senderId).select('username profilePicture').lean();
    emitToUser(receiverId, 'messageNotification', {
      type: 'message',
      userId: senderId,
      userDetails: sender,
      text: fields.message || '',
      conversationId: conversation._id,
    });
  }

  return payload;
};
