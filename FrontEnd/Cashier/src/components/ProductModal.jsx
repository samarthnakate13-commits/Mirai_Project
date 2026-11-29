import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Package, Loader2, Save, MapPin } from 'lucide-react';
import { apiCall } from '../config/api';
import { MiraiSelect } from './MiraiSelect';

const WAREHOUSE_OPTIONS = [
  { value: 'Warehouse A', label: 'Warehouse A' },
  { value: 'Warehouse B', label: 'Warehouse B' },
  { value: 'Warehouse C', label: 'Warehouse C' },
  { value: 'Warehouse D', label: 'Warehouse D' },
];

export const ProductModal = ({ isOpen, onClose, productToEdit, onProductSaved }) => {
  const isEditing = !!productToEdit;

  const [productId, setProductId] = useState('');
  const [productName, setProductName] = useState('');
  const [category, setCategory] = useState('General');
  const [currentStock, setCurrentStock] = useState('0');
  const [sellingPrice, setSellingPrice] = useState('');
  const [purchasePrice, setPurchasePrice] = useState('');
  const [sellerId, setSellerId] = useState('');
  const [warehouseLocation, setWarehouseLocation] = useState('Warehouse A');
  const [reorderLevel, setReorderLevel] = useState('10');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (productToEdit) {
      setProductId(productToEdit.product_id || '');
      setProductName(productToEdit.product_name || '');
      setCategory(productToEdit.category || 'General');
      setCurrentStock(productToEdit.current_stock?.toString() || '0');
      setSellingPrice(productToEdit.selling_price?.toString() || '');
      setPurchasePrice(productToEdit.purchase_price?.toString() || '');
      setSellerId(productToEdit.seller_id || '');
      
      const loc = productToEdit.warehouse_location || '';
      const isValidWarehouse = WAREHOUSE_OPTIONS.some((opt) => opt.value === loc);
      setWarehouseLocation(isValidWarehouse ? loc : '');
      setReorderLevel((productToEdit.reorder_level ?? 10).toString());
    } else {
      // Auto generate a new ID like PROD104
      setProductId('PROD' + Math.floor(100 + Math.random() * 900));
      setProductName('');
      setCategory('General');
      setCurrentStock('10');
      setSellingPrice('');
      setPurchasePrice('');
      setSellerId('SEL001');
      setWarehouseLocation('Warehouse A');
      setReorderLevel('10');
    }
    setError('');
  }, [productToEdit, isOpen]);

  if (!isOpen) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!productId.trim() || !productName.trim() || !sellingPrice) {
      setError('Please fill in Product ID, Product Name, and Selling Price.');
      return;
    }

    if (!warehouseLocation) {
      setError('Please select a valid warehouse location (Warehouse A, B, C, or D).');
      return;
    }

    const parsedReorder = parseInt(reorderLevel, 10);
    if (Number.isNaN(parsedReorder) || parsedReorder < 0) {
      setError('Reorder Level must be a non-negative integer.');
      return;
    }

    setLoading(true);

    try {
      if (isEditing) {
        // PATCH only changed fields
        const patchPayload = {};
        if (productName !== productToEdit.product_name) patchPayload.product_name = productName.trim();
        if (category !== productToEdit.category) patchPayload.category = category.trim();
        if (parseInt(currentStock) !== productToEdit.current_stock) patchPayload.current_stock = parseInt(currentStock) || 0;
        if (parseFloat(sellingPrice) !== productToEdit.selling_price) patchPayload.selling_price = parseFloat(sellingPrice) || 0;
        if (purchasePrice && parseFloat(purchasePrice) !== productToEdit.purchase_price) patchPayload.purchase_price = parseFloat(purchasePrice);
        if (sellerId !== productToEdit.seller_id) patchPayload.seller_id = sellerId.trim();
        if (warehouseLocation !== productToEdit.warehouse_location) patchPayload.warehouse_location = warehouseLocation;
        if (parsedReorder !== (productToEdit.reorder_level ?? 10)) patchPayload.reorder_level = parsedReorder;

        await apiCall(`/products/${productToEdit.product_id}`, {
          method: 'PATCH',
          body: JSON.stringify(patchPayload),
        });
        onProductSaved('Product updated successfully!');
      } else {
        // POST new product
        const postPayload = {
          product_id: productId.trim(),
          product_name: productName.trim(),
          category: category.trim() || 'General',
          current_stock: parseInt(currentStock) || 0,
          selling_price: parseFloat(sellingPrice) || 0,
          purchase_price: purchasePrice ? parseFloat(purchasePrice) : null,
          seller_id: sellerId.trim() || null,
          warehouse_location: warehouseLocation,
          reorder_level: parsedReorder,
        };

        await apiCall('/products/', {
          method: 'POST',
          body: JSON.stringify(postPayload),
        });
        onProductSaved('New product created successfully!');
      }
      onClose();
    } catch (err) {
      setError(err.message || 'Failed to save product.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#111111]/45">
        <motion.div
          initial={{ opacity: 0, scale: 0.96 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.96 }}
          transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
          className="w-full max-w-xl bg-white border border-[#E3DCCB] rounded-[24px] shadow-[0_20px_60px_rgba(17,17,17,0.14)] overflow-hidden"
        >
          {/* Header */}
          <div className="px-7 py-5 border-b border-[#E3DCCB] flex items-center justify-between bg-[#FAF7F0]">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-[rgba(217,84,30,0.12)] text-[#D9541E] flex items-center justify-center">
                <Package className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-[20px] font-heading font-extrabold text-[#111111]">
                  {isEditing ? 'Edit Product' : 'Add New Product'}
                </h3>
                <p className="text-[13px] text-[#6B665C]">
                  {isEditing ? `Updating ${productToEdit.product_id}` : 'Fill in the details for inventory catalog'}
                </p>
              </div>
            </div>
            <button
              onClick={onClose}
              type="button"
              className="p-2 rounded-full hover:bg-[#E3DCCB]/40 text-[#6B665C] hover:text-[#111111] transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Error Message */}
          {error && (
            <div className="mx-7 mt-4 p-3.5 rounded-[14px] bg-[#FAF7F0] border border-[#D9541E]/40 text-[#D9541E] text-[13px] font-medium">
              {error}
            </div>
          )}

          {/* Form */}
          <form onSubmit={handleSubmit} className="p-7 space-y-4 max-h-[75vh] overflow-y-auto">
            <div className="grid grid-cols-2 gap-4">
              {/* Product ID */}
              <div>
                <label className="block text-[12px] font-bold text-[#6B665C] uppercase tracking-[0.08em] mb-1.5">
                  PRODUCT ID <span className="text-[#D9541E]">*</span>
                </label>
                <input
                  type="text"
                  required
                  disabled={isEditing}
                  placeholder="e.g. PROD001"
                  value={productId}
                  onChange={(e) => setProductId(e.target.value)}
                  className="w-full h-[52px] px-4 bg-[#FAF7F0] border border-[#E3DCCB] rounded-[14px] text-[15px] font-medium text-[#111111] disabled:opacity-50 focus:outline-none focus:border-[#D9541E] focus:ring-[3px] focus:ring-[rgba(217,84,30,0.20)] transition-all font-ui"
                />
              </div>

              {/* Category */}
              <div>
                <label className="block text-[12px] font-bold text-[#6B665C] uppercase tracking-[0.08em] mb-1.5">
                  CATEGORY
                </label>
                <input
                  type="text"
                  placeholder="e.g. Groceries, Dairy"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full h-[52px] px-4 bg-[#FAF7F0] border border-[#E3DCCB] rounded-[14px] text-[15px] text-[#111111] focus:outline-none focus:border-[#D9541E] focus:ring-[3px] focus:ring-[rgba(217,84,30,0.20)] transition-all font-ui"
                />
              </div>
            </div>

            {/* Product Name */}
            <div>
              <label className="block text-[12px] font-bold text-[#6B665C] uppercase tracking-[0.08em] mb-1.5">
                PRODUCT NAME <span className="text-[#D9541E]">*</span>
              </label>
              <input
                type="text"
                required
                placeholder="e.g. Basmati Rice 5kg"
                value={productName}
                onChange={(e) => setProductName(e.target.value)}
                className="w-full h-[52px] px-4 bg-[#FAF7F0] border border-[#E3DCCB] rounded-[14px] text-[15px] text-[#111111] focus:outline-none focus:border-[#D9541E] focus:ring-[3px] focus:ring-[rgba(217,84,30,0.20)] transition-all font-ui"
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              {/* Selling Price */}
              <div>
                <label className="block text-[12px] font-bold text-[#6B665C] uppercase tracking-[0.08em] mb-1.5">
                  SELLING PRICE (₹) <span className="text-[#D9541E]">*</span>
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  placeholder="0.00"
                  value={sellingPrice}
                  onChange={(e) => setSellingPrice(e.target.value)}
                  className="w-full h-[52px] px-4 bg-[#FAF7F0] border border-[#E3DCCB] rounded-[14px] text-[15px] text-[#111111] focus:outline-none focus:border-[#D9541E] focus:ring-[3px] focus:ring-[rgba(217,84,30,0.20)] transition-all font-ui tabular-nums"
                />
              </div>

              {/* Purchase Price */}
              <div>
                <label className="block text-[12px] font-bold text-[#6B665C] uppercase tracking-[0.08em] mb-1.5">
                  PURCHASE PRICE (₹)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder="0.00"
                  value={purchasePrice}
                  onChange={(e) => setPurchasePrice(e.target.value)}
                  className="w-full h-[52px] px-4 bg-[#FAF7F0] border border-[#E3DCCB] rounded-[14px] text-[15px] text-[#111111] focus:outline-none focus:border-[#D9541E] focus:ring-[3px] focus:ring-[rgba(217,84,30,0.20)] transition-all font-ui tabular-nums"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              {/* Current Stock */}
              <div>
                <label className="block text-[12px] font-bold text-[#6B665C] uppercase tracking-[0.08em] mb-1.5">
                  STOCK QUANTITY
                </label>
                <input
                  type="number"
                  min="0"
                  placeholder="0"
                  value={currentStock}
                  onChange={(e) => setCurrentStock(e.target.value)}
                  className="w-full h-[52px] px-4 bg-[#FAF7F0] border border-[#E3DCCB] rounded-[14px] text-[15px] text-[#111111] focus:outline-none focus:border-[#D9541E] focus:ring-[3px] focus:ring-[rgba(217,84,30,0.20)] transition-all font-ui tabular-nums"
                />
              </div>

              {/* Warehouse Location: Custom MiraiSelect with pin icon */}
              <div>
                <label className="block text-[12px] font-bold text-[#6B665C] uppercase tracking-[0.08em] mb-1.5">
                  WAREHOUSE LOCATION <span className="text-[#D9541E]">*</span>
                </label>
                <MiraiSelect
                  value={warehouseLocation}
                  onChange={(e) => setWarehouseLocation(e.target.value)}
                  options={WAREHOUSE_OPTIONS}
                  placeholder="Select warehouse..."
                  leadingIcon={<MapPin className="w-4 h-4 text-[#D9541E]" />}
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              {/* Reorder Level */}
              <div>
                <label className="block text-[12px] font-bold text-[#6B665C] uppercase tracking-[0.08em] mb-1.5">
                  REORDER LEVEL
                </label>
                <input
                  type="number"
                  min="0"
                  step="1"
                  placeholder="10"
                  value={reorderLevel}
                  onChange={(e) => setReorderLevel(e.target.value)}
                  className="w-full h-[52px] px-4 bg-[#FAF7F0] border border-[#E3DCCB] rounded-[14px] text-[15px] text-[#111111] focus:outline-none focus:border-[#D9541E] focus:ring-[3px] focus:ring-[rgba(217,84,30,0.20)] transition-all font-ui tabular-nums"
                />
              </div>

              {/* Seller ID */}
              <div>
                <label className="block text-[12px] font-bold text-[#6B665C] uppercase tracking-[0.08em] mb-1.5">
                  SELLER / SUPPLIER ID
                </label>
                <input
                  type="text"
                  placeholder="e.g. SEL001"
                  value={sellerId}
                  onChange={(e) => setSellerId(e.target.value)}
                  className="w-full h-[52px] px-4 bg-[#FAF7F0] border border-[#E3DCCB] rounded-[14px] text-[15px] text-[#111111] focus:outline-none focus:border-[#D9541E] focus:ring-[3px] focus:ring-[rgba(217,84,30,0.20)] transition-all font-ui"
                />
              </div>
            </div>

            {/* Modal Actions */}
            <div className="flex items-center justify-end gap-3 pt-4 border-t border-[#E3DCCB]">
              <button
                type="button"
                onClick={onClose}
                className="h-[52px] px-6 rounded-full border border-[#111111] bg-white text-[#111111] hover:bg-[#111111] hover:text-[#F3EEE3] font-semibold text-[14px] transition-colors font-ui"
              >
                Cancel
              </button>
              <motion.button
                type="submit"
                disabled={loading}
                whileHover={{ scale: 1.02 }}
                whileTap={{ scale: 0.98 }}
                className="h-[52px] px-8 rounded-full bg-[#D9541E] hover:bg-[#BF4615] text-white font-bold text-[14px] flex items-center gap-2 shadow-[0_4px_16px_rgba(217,84,30,0.25)] disabled:opacity-40 disabled:cursor-not-allowed transition-all font-ui"
              >
                {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                <span>{isEditing ? 'Save Changes' : 'Create Product'}</span>
              </motion.button>
            </div>
          </form>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};
