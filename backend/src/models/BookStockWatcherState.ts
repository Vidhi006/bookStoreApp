import mongoose, { Document, Model, Schema } from 'mongoose';

export const BOOK_STOCK_WATCHER_STATE_ID = 'book-stock-change-stream';

export interface IBookStockWatcherState extends Document {
  key: string;
  ownerId?: string;
  leaseUntil?: Date;
  resumeToken?: unknown;
  startAtOperationTime?: unknown;
}

const BookStockWatcherStateSchema = new Schema<IBookStockWatcherState>(
  {
    key: { type: String, required: true, unique: true },
    ownerId: { type: String },
    leaseUntil: { type: Date },
    resumeToken: { type: Schema.Types.Mixed },
    startAtOperationTime: { type: Schema.Types.Mixed },
  },
  { versionKey: false, collection: 'bookStockWatcherState' }
);

const BookStockWatcherStateModel: Model<IBookStockWatcherState> =
  (mongoose.models.BookStockWatcherState as Model<IBookStockWatcherState>) ||
  mongoose.model<IBookStockWatcherState>(
    'BookStockWatcherState',
    BookStockWatcherStateSchema
  );

export default BookStockWatcherStateModel;
