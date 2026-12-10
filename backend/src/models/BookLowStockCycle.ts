import mongoose, { Document, Model, Schema } from 'mongoose';

export interface IBookLowStockCycle extends Document {
  bookId: string;
  cycleId: string;
  isLowStock: boolean;
  stock: number;
  updatedAt: Date;
}

const BookLowStockCycleSchema = new Schema<IBookLowStockCycle>(
  {
    bookId: { type: String, required: true, unique: true },
    cycleId: { type: String, required: true },
    isLowStock: { type: Boolean, required: true, default: false },
    stock: { type: Number, required: true },
  },
  { timestamps: true, collection: 'bookLowStockCycles' }
);

const BookLowStockCycleModel: Model<IBookLowStockCycle> =
  (mongoose.models.BookLowStockCycle as Model<IBookLowStockCycle>) ||
  mongoose.model<IBookLowStockCycle>(
    'BookLowStockCycle',
    BookLowStockCycleSchema
  );

export default BookLowStockCycleModel;
