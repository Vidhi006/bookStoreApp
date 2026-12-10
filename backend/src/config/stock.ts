const thresholdValue = process.env.LOW_STOCK_THRESHOLD;
const configuredThreshold = Number(thresholdValue);
const isValidThreshold =
  Number.isInteger(configuredThreshold) && configuredThreshold > 0;

if (thresholdValue !== undefined && !isValidThreshold) {
  console.warn('LOW_STOCK_THRESHOLD must be a positive integer; using the default of 4.');
}

export const LOW_STOCK_THRESHOLD = isValidThreshold ? configuredThreshold : 4;

//check karta hai ki current stock low-stock range mein hai ya nahi
export function isActiveLowStock(stock: number): boolean {
  return Number.isFinite(stock) && stock > 0 && stock <= LOW_STOCK_THRESHOLD;
}

//old aur new stock compare karta hai
export function crossedIntoLowStock(previousStock: number, stock: number): boolean {
  return (
    stock < previousStock &&
    previousStock > LOW_STOCK_THRESHOLD &&
    stock <= LOW_STOCK_THRESHOLD
  );
}
