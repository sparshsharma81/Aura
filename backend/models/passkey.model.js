import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

/**
 * A WebAuthn credential (fingerprint / Face ID / PIN / security key) registered by a user.
 * Only the PUBLIC key is stored: the private key never leaves the user's device, and no
 * biometric data is ever sent to the server.
 */
const passkeySchema = new mongoose.Schema(
  {
    user: { type: ObjectId, ref: 'User', required: true, index: true },
    credentialId: { type: String, required: true, unique: true }, // base64url
    publicKey: { type: Buffer, required: true },
    counter: { type: Number, default: 0 },
    transports: [{ type: String }],
    deviceType: { type: String }, // 'singleDevice' | 'multiDevice'
    backedUp: { type: Boolean, default: false },
    name: { type: String, default: 'This device', trim: true, maxlength: 60 },
    lastUsedAt: { type: Date },
  },
  { timestamps: true },
);

export const Passkey = mongoose.model('Passkey', passkeySchema);
