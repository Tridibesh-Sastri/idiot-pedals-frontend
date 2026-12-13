import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
} from "react";
import { CartItem } from "../types";
import { STORAGE_KEYS } from "../services/apiConfig";
import { secureStorage } from "../lib/security";
import {
  canAddToCart,
  clampItemQuantity,
  maxQuantityForItem,
  PREORDER_MIXED_CART_TOAST,
  sanitizeStoredCartItem,
} from "../lib/preorder";
import { useToast } from "./ToastContext";

interface CartContextType {
  items: CartItem[];
  addItem: (item: CartItem, quantity?: number) => boolean;
  removeItem: (id: string) => void;
  updateQuantity: (id: string, quantity: number) => void;
  replaceItem: (item: CartItem) => boolean;
  clearCart: () => void;
  subtotal: number;
  shippingFee: number;
  total: number;
  totalQuantity: number;
  isCartOpen: boolean;
  setIsCartOpen: (open: boolean) => void;
}

const CartContext = createContext<CartContextType | undefined>(undefined);

export const CartProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { showToast } = useToast();
  const [items, setItems] = useState<CartItem[]>(() => {
    const raw = secureStorage.get<unknown>(STORAGE_KEYS.CART, []);
    if (!Array.isArray(raw)) return [];
    return raw
      .map(sanitizeStoredCartItem)
      .filter((item): item is CartItem => item !== null);
  });

  const [isCartOpen, setIsCartOpen] = useState(false);

  // Persist cart contents (shape-sanitised on the way in).
  useEffect(() => {
    secureStorage.set(STORAGE_KEYS.CART, items);
  }, [items]);

  const addItem = useCallback(
    (item: CartItem, quantity = 1): boolean => {
      if (!item || typeof item.id !== "string" || !item.id) return false;
      if (!canAddToCart(items, item)) {
        showToast(PREORDER_MIXED_CART_TOAST, "error");
        return false;
      }

      const maxQty = maxQuantityForItem(item);
      const safeQty = clampItemQuantity(quantity, item);

      setItems((prev) => {
        if (!canAddToCart(prev, item)) return prev;
        const exists = prev.find((entry) => entry.id === item.id);
        if (exists) {
          return prev.map((entry) =>
            entry.id === item.id
              ? {
                  ...entry,
                  // refresh display data from the latest product fetch
                  name: item.name,
                  subtitle: item.subtitle,
                  price: item.price,
                  image: item.image,
                  availableStock: item.availableStock,
                  fulfillmentType: item.fulfillmentType,
                  preorderEstimate: item.preorderEstimate,
                  quantity: Math.min(maxQty, entry.quantity + safeQty),
                }
              : entry,
          );
        }

        return [...prev, { ...item, quantity: safeQty }];
      });

      setIsCartOpen(true);
      return true;
    },
    [items, showToast],
  );

  const removeItem = useCallback((id: string) => {
    setItems((prev) => prev.filter((entry) => entry.id !== id));
  }, []);

  const updateQuantity = useCallback(
    (id: string, quantity: number) => {
      if (quantity <= 0) {
        removeItem(id);
        return;
      }
      setItems((prev) =>
        prev.map((entry) =>
          entry.id === id
            ? { ...entry, quantity: clampItemQuantity(quantity, entry) }
            : entry,
        ),
      );
    },
    [removeItem],
  );

  /**
   * Sets a single line to exactly this item + quantity — inserting it if the
   * cart doesn't have it yet, overwriting the quantity if it does. Used by
   * "Buy Now", which must always reflect the chosen quantity, never stack
   * onto whatever was already in the cart.
   */
  const replaceItem = useCallback(
    (item: CartItem): boolean => {
      if (!item || typeof item.id !== "string" || !item.id) return false;
      if (!canAddToCart(items, item)) {
        showToast(PREORDER_MIXED_CART_TOAST, "error");
        return false;
      }

      const safeQty = clampItemQuantity(item.quantity, item);

      setItems((prev) => {
        if (!canAddToCart(prev, item)) return prev;
        const exists = prev.some((entry) => entry.id === item.id);

        if (exists) {
          return prev.map((entry) =>
            entry.id === item.id
              ? { ...entry, ...item, quantity: safeQty }
              : entry,
          );
        }

        return [...prev, { ...item, quantity: safeQty }];
      });
      return true;
    },
    [items, showToast],
  );

  const clearCart = useCallback(() => setItems([]), []);

  const subtotal = items.reduce(
    (sum, item) => sum + item.price * clampItemQuantity(item.quantity, item),
    0,
  );
  const shippingFee = 0;
  const total = subtotal + shippingFee;
  const totalQuantity = items.reduce(
    (sum, item) => sum + clampItemQuantity(item.quantity, item),
    0,
  );

  return (
    <CartContext.Provider
      value={{
        items,
        addItem,
        removeItem,
        updateQuantity,
        replaceItem,
        clearCart,
        subtotal,
        shippingFee,
        total,
        totalQuantity,
        isCartOpen,
        setIsCartOpen,
      }}
    >
      {children}
    </CartContext.Provider>
  );
};

/**
 * Custom hook to access the CartContext.
 * Throws an informative error if used outside a CartProvider.
 */
export const useCart = () => {
  const context = useContext(CartContext);
  if (!context) {
    throw new Error("useCart must be used within a CartProvider");
  }
  return context;
};
