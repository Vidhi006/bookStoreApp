import mongoose, { Document, Model, Schema } from 'mongoose';

export const LOW_STOCK_WISHLIST_NOTIFICATION = 'low_stock_wishlist' as const;

export interface INotification extends Document {
  userId: mongoose.Types.ObjectId;
  bookId: string;
  bookTitle?: string;
  stockAtNotification?: number;
  cycleId?: string;
  type: typeof LOW_STOCK_WISHLIST_NOTIFICATION;
  message: string;
  isRead: boolean;
  emailSent: boolean;
  emailStatus: 'pending' | 'sending' | 'sent' | 'failed' | 'uncertain';
  emailClaimToken?: string;
  emailError?: string;
  emailSentAt?: Date;
  createdAt: Date;
}

const NotificationSchema = new Schema<INotification>(
  {
    userId:    { type: Schema.Types.ObjectId, ref: 'User', required: true },
    bookId:    { type: String, required: true },
    bookTitle: { type: String },
    stockAtNotification: { type: Number },
    cycleId: { type: String },
    type:      { type: String, enum: [LOW_STOCK_WISHLIST_NOTIFICATION], required: true },
    message:   { type: String, required: true },
    isRead:    { type: Boolean, default: false },
    emailSent: { type: Boolean, default: false },
    emailStatus: {
      type: String,
      enum: ['pending', 'sending', 'sent', 'failed', 'uncertain'],
      default: 'pending',
    },
    emailClaimToken: { type: String },
    emailError: { type: String },
    emailSentAt: { type: Date },
    createdAt: { type: Date, default: Date.now },
  },
  { versionKey: false }
);

NotificationSchema.index(
  { userId: 1, bookId: 1, type: 1, cycleId: 1 },
  {
    unique: true,
    partialFilterExpression: { cycleId: { $type: 'string' } },
  }
);

const NotificationModel: Model<INotification> =
  (mongoose.models.Notification as Model<INotification>) ||
  mongoose.model<INotification>('Notification', NotificationSchema);

export default NotificationModel;
