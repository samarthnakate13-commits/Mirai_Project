import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Plus, Search, Edit3, Trash2, MapPin, RefreshCw, AlertCircle, Box, Loader2 } from 'lucide-react';
import { apiCall } from '../config/api';
import { ProductModal } from './ProductModal';

// Animated Counter component using requestAnimationFrame
const AnimatedCounter = ({ value, className = '' }) => {
  const [displayValue, setDisplayValue] = useState(value);

  useEffect(() => {
    let startTimestamp = null;
    const startValue = displayValue;
    const endValue = Number(value) || 0;
    const duration = 500; // 0.5s tween

    if (startValue === endValue) return;

    const step = (timestamp) => {
      if (!startTimestamp) startTimestamp = timestamp;
      const progress = Math.min((timestamp - startTimestamp) / duration, 1);
      const current = Math.floor(startValue + (endValue - startValue) * progress);
      setDisplayValue(current);
      if (progress < 1) {
        window.requestAnimationFrame(step);
      } else {
        setDisplayValue(endValue);
      }
    };

    const animId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(animId);
  }, [value]);

  return <span className={className}>{displayValue}</span>;
};

export const InventoryView = ({ onToast }) => {
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [productToEdit, setProductToEdit] = useState(null);

  // Delete Confirm State
  const [productToDelete, setProductToDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const fetchProducts = async () => {
    setLoading(true);
    setError('');
    try {
      const data = await apiCall('/products/');
      setProducts(data || []);
    } catch (err) {
      setError(err.message || 'Failed to fetch inventory products.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchProducts();
  }, []);

  const handleAddClick = () => {
    setProductToEdit(null);
    setIsModalOpen(true);
  };

  const handleEditClick = (product) => {
    setProductToEdit(product);
    setIsModalOpen(true);
  };

  const handleDeleteConfirm = async () => {
    if (!productToDelete) return;
    setDeleting(true);
    try {
      await apiCall(`/products/${productToDelete.product_id}`, {
        method: 'DELETE',
      });
      onToast(`Product ${productToDelete.product_id} deleted successfully.`, 'success');
      setProducts((prev) => prev.filter((p) => p.product_id !== productToDelete.product_id));
      setProductToDelete(null);
    } catch (err) {
      onToast(err.message || 'Failed to delete product.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  // Filter products by search query
  const filteredProducts = products.filter((p) => {
    const q = searchQuery.toLowerCase();
    return (
      (p.product_id && p.product_id.toLowerCase().includes(q)) ||
      (p.product_name && p.product_name.toLowerCase().includes(q)) ||
      (p.category && p.category.toLowerCase().includes(q)) ||
      (p.warehouse_location && p.warehouse_location.toLowerCase().includes(q))
    );
  });

  const totalCount = products.length;
  const lowStockCount = products.filter((p) => (p.current_stock || 0) < 5).length;

  return (
    <div className="space-y-7">
      {/* Page Header (Sequence 1: Fades down on mount) */}
      <motion.div
        initial={{ opacity: 0, y: -14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
        className="flex flex-col sm:flex-row sm:items-center justify-between gap-4"
      >
        <div>
          <h1 className="text-[38px] lg:text-[44px] font-heading font-extrabold text-[#111111] tracking-[-0.025em] leading-[1.05]">
            Inventory Management
          </h1>
          <p className="text-[16px] text-[#6B665C] mt-1.5 font-ui">
            Product catalog, real-time stock levels, and warehouse locations
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {/* Refresh Secondary Button */}
          <motion.button
            onClick={fetchProducts}
            whileHover={{ scale: 1.03 }}
            whileTap={{ scale: 0.96 }}
            className="h-[52px] w-[52px] rounded-full border border-[#111111] bg-white text-[#111111] hover:bg-[#111111] hover:text-[#F3EEE3] flex items-center justify-center transition-colors shadow-sm"
            title="Refresh Inventory"
          >
            <RefreshCw className={`w-5 h-5 ${loading ? 'animate-spin' : ''}`} />
          </motion.button>

          {/* Add Product Primary Button */}
          <motion.button
            onClick={handleAddClick}
            whileHover={{ scale: 1.02 }}
            whileTap={{ scale: 0.98 }}
            className="h-[52px] px-7 rounded-full bg-[#D9541E] hover:bg-[#BF4615] text-white font-bold text-[15px] flex items-center gap-2.5 shadow-[0_4px_16px_rgba(217,84,30,0.25)] transition-all font-ui"
          >
            <Plus className="w-5 h-5 stroke-[2.5]" />
            <span>Add Product</span>
          </motion.button>
        </div>
      </motion.div>

      {/* Search & Stats Card (Card Stagger 1) */}
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
        className="bg-white rounded-[24px] border border-[#E3DCCB] shadow-[0_12px_40px_rgba(17,17,17,0.06)] p-6 lg:p-7 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-5"
      >
        {/* Search Input Box */}
        <div className="relative flex-1 max-w-lg">
          <input
            type="text"
            placeholder="Search by Product ID, name, category, location..."
            value={searchQuery}
            onFocus={() => setSearchFocused(true)}
            onBlur={() => setSearchFocused(false)}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full h-[52px] pl-12 pr-5 bg-[#FAF7F0] border border-[#E3DCCB] rounded-[14px] text-[15px] text-[#111111] placeholder:text-[#6B665C]/60 focus:outline-none focus:border-[#D9541E] focus:ring-[3px] focus:ring-[rgba(217,84,30,0.20)] transition-all font-ui"
          />
          <Search
            className="w-5 h-5 absolute left-4 top-1/2 -translate-y-1/2 transition-colors pointer-events-none"
            style={{ color: searchFocused ? '#D9541E' : '#6B665C' }}
          />
        </div>

        {/* Stats Pill Badges: Instrument Serif numbers */}
        <div className="flex items-center gap-6 self-start md:self-center font-ui text-[14px]">
          <div className="flex items-baseline gap-2">
            <span className="text-[12px] font-bold text-[#6B665C] uppercase tracking-[0.08em]">
              Total Items:
            </span>
            <AnimatedCounter
              value={totalCount}
              className="text-[28px] font-serif font-normal text-[#111111] leading-none"
            />
          </div>

          <div className="h-5 w-[1px] bg-[#E3DCCB]" />

          <div className="flex items-baseline gap-2">
            <span className="text-[12px] font-bold text-[#6B665C] uppercase tracking-[0.08em]">
              Low Stock:
            </span>
            <AnimatedCounter
              value={lowStockCount}
              className="text-[28px] font-serif font-normal text-[#D9541E] leading-none"
            />
          </div>
        </div>
      </motion.div>

      {/* Inventory Table Card (Card Stagger 2) */}
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45, delay: 0.16, ease: [0.22, 1, 0.36, 1] }}
        className="bg-white rounded-[24px] border border-[#E3DCCB] shadow-[0_12px_40px_rgba(17,17,17,0.06)] overflow-hidden"
      >
        {loading ? (
          <div className="py-24 flex flex-col items-center justify-center space-y-3">
            <Loader2 className="w-9 h-9 text-[#D9541E] animate-spin" />
            <p className="text-[14px] font-semibold text-[#6B665C] font-ui">
              Loading inventory catalog...
            </p>
          </div>
        ) : error ? (
          <div className="py-20 px-6 text-center space-y-4">
            <AlertCircle className="w-10 h-10 text-[#D9541E] mx-auto" />
            <p className="text-[15px] font-semibold text-[#111111]">{error}</p>
            <button
              onClick={fetchProducts}
              className="px-6 py-2.5 rounded-full border border-[#111111] bg-white hover:bg-[#111111] hover:text-[#F3EEE3] text-[13px] font-semibold text-[#111111] transition-colors"
            >
              Retry Loading
            </button>
          </div>
        ) : filteredProducts.length === 0 ? (
          <div className="py-24 px-6 text-center space-y-4">
            <div className="w-16 h-16 rounded-full bg-[#FAF7F0] border border-[#E3DCCB] text-[#D9541E] flex items-center justify-center mx-auto">
              <Box className="w-8 h-8" />
            </div>
            <div className="space-y-1">
              <h3 className="text-[18px] font-heading font-extrabold text-[#111111]">
                {searchQuery ? 'No matching products found' : 'No products yet'}
              </h3>
              <p className="text-[14px] text-[#6B665C] max-w-sm mx-auto font-ui">
                {searchQuery
                  ? 'Try clearing your search terms or filter criteria.'
                  : 'Your inventory catalog is empty. Add your first product to begin.'}
              </p>
            </div>
            {!searchQuery && (
              <button
                onClick={handleAddClick}
                className="h-[48px] px-7 rounded-full bg-[#D9541E] hover:bg-[#BF4615] text-white font-bold text-[14px] shadow-md inline-flex items-center gap-2 transition-all font-ui"
              >
                <Plus className="w-4 h-4" />
                <span>Add Product Now</span>
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#FAF7F0] border-b border-[#E3DCCB] text-[12px] font-bold text-[#6B665C] uppercase tracking-[0.08em] font-ui">
                  <th className="py-4 px-6 whitespace-nowrap">PRODUCT ID</th>
                  <th className="py-4 px-5 whitespace-nowrap">PRODUCT NAME</th>
                  <th className="py-4 px-5 whitespace-nowrap">CATEGORY</th>
                  <th className="py-4 px-5 whitespace-nowrap min-w-[130px]">STOCK</th>
                  <th className="py-4 px-5 whitespace-nowrap">REORDER LEVEL</th>
                  <th className="py-4 px-5 whitespace-nowrap">SELLING PRICE</th>
                  <th className="py-4 px-5 whitespace-nowrap">LOCATION</th>
                  <th className="py-4 px-6 text-right whitespace-nowrap">ACTIONS</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFE9DA] text-[15px] font-ui">
                <AnimatePresence>
                  {filteredProducts.map((prod, index) => {
                    const stock = prod.current_stock ?? 0;

                    // Stagger only first 15 rows
                    const staggerDelay = index < 15 ? index * 0.025 : 0;

                    return (
                      <motion.tr
                        key={prod.product_id}
                        layout
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -8 }}
                        transition={{
                          duration: 0.3,
                          delay: staggerDelay,
                          ease: [0.22, 1, 0.36, 1],
                        }}
                        className="hover:bg-[#FAF7F0] transition-colors group"
                      >
                        {/* Product ID in Inter tabular numbers (no monospace) */}
                        <td className="py-4.5 px-6 font-semibold text-[#111111] tabular-nums">
                          {prod.product_id}
                        </td>

                        {/* Product Name */}
                        <td className="py-4.5 px-5 font-semibold text-[#111111]">
                          {prod.product_name}
                        </td>

                        {/* Category Chip: cream pill with ink text */}
                        <td className="py-4.5 px-5">
                          <span className="inline-block px-3 py-1 rounded-full bg-[#FAF7F0] border border-[#E3DCCB] text-[#111111] font-medium text-[12px]">
                            {prod.category || 'General'}
                          </span>
                        </td>

                        {/* Stock Pills (No red/green):
                            0 = solid orange pill with white text + subtle pulse
                            < 5 = orange-tinted pill
                            healthy = cream pill with ink text */}
                        <td className="py-4.5 px-5 align-middle whitespace-nowrap">
                          {stock === 0 ? (
                            <motion.span
                              animate={{ scale: [1, 1.05, 1] }}
                              transition={{ duration: 1.2, times: [0, 0.5, 1], ease: 'easeInOut' }}
                              className="inline-flex items-center justify-center whitespace-nowrap min-w-[90px] px-3.5 py-1 rounded-full bg-[#D9541E] text-white text-[12px] font-bold shadow-sm"
                            >
                              0 units
                            </motion.span>
                          ) : stock < 5 ? (
                            <span className="inline-flex items-center justify-center whitespace-nowrap min-w-[90px] px-3.5 py-1 rounded-full bg-[rgba(217,84,30,0.12)] border border-[rgba(217,84,30,0.25)] text-[#D9541E] text-[12px] font-bold">
                              {stock} units
                            </span>
                          ) : (
                            <span className="inline-flex items-center justify-center whitespace-nowrap min-w-[90px] px-3.5 py-1 rounded-full bg-[#FAF7F0] border border-[#E3DCCB] text-[#111111] text-[12px] font-semibold">
                              {stock} units
                            </span>
                          )}
                        </td>

                        {/* Reorder Level */}
                        <td className="py-4.5 px-5 align-middle whitespace-nowrap font-semibold text-[#6B665C] tabular-nums">
                          {prod.reorder_level ?? 10} units
                        </td>

                        {/* Selling Price */}
                        <td className="py-4.5 px-5 font-bold text-[#111111] tabular-nums">
                          ₹{Number(prod.selling_price || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                        </td>

                        {/* Warehouse Location with small orange pin */}
                        <td className="py-4.5 px-5 text-[#6B665C]">
                          <div className="flex items-center gap-1.5">
                            <MapPin className="w-4 h-4 text-[#D9541E] shrink-0" />
                            <span className="truncate">{prod.warehouse_location || 'Unassigned'}</span>
                          </div>
                        </td>

                        {/* Action Buttons: Ink icons, hover orange */}
                        <td className="py-4.5 px-6 text-right">
                          <div className="flex items-center justify-end gap-2">
                            <button
                              onClick={() => handleEditClick(prod)}
                              className="p-2 rounded-full hover:bg-[#FAF7F0] text-[#111111] hover:text-[#D9541E] transition-colors"
                              title="Edit Product"
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>

                            <button
                              onClick={() => setProductToDelete(prod)}
                              className="p-2 rounded-full hover:bg-[#FAF7F0] text-[#111111] hover:text-[#D9541E] transition-colors"
                              title="Delete Product"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </motion.tr>
                    );
                  })}
                </AnimatePresence>
              </tbody>
            </table>
          </div>
        )}
      </motion.div>

      {/* Add / Edit Product Modal */}
      <ProductModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        productToEdit={productToEdit}
        onProductSaved={(msg) => {
          onToast(msg, 'success');
          fetchProducts();
        }}
      />

      {/* Delete Confirmation Modal (Mirai Dim Backdrop, White Card 24px) */}
      <AnimatePresence>
        {productToDelete && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#111111]/45">
            <motion.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
              className="w-full max-w-md bg-white border border-[#E3DCCB] rounded-[24px] p-7 shadow-[0_20px_60px_rgba(17,17,17,0.14)] space-y-4 text-center"
            >
              <div className="w-12 h-12 rounded-full bg-[rgba(217,84,30,0.12)] text-[#D9541E] flex items-center justify-center mx-auto">
                <Trash2 className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-[20px] font-heading font-extrabold text-[#111111]">
                  Delete Product?
                </h3>
                <p className="text-[14px] text-[#6B665C] mt-1.5 font-ui">
                  Are you sure you want to delete <span className="font-bold text-[#111111]">{productToDelete.product_name}</span> ({productToDelete.product_id})? This action cannot be undone.
                </p>
              </div>
              <div className="flex items-center justify-center gap-3 pt-3">
                <button
                  onClick={() => setProductToDelete(null)}
                  className="h-[48px] px-6 rounded-full border border-[#111111] bg-white text-[#111111] hover:bg-[#111111] hover:text-[#F3EEE3] text-[14px] font-semibold transition-colors"
                >
                  Cancel
                </button>
                <motion.button
                  onClick={handleDeleteConfirm}
                  disabled={deleting}
                  whileHover={{ scale: 1.02 }}
                  whileTap={{ scale: 0.98 }}
                  className="h-[48px] px-7 rounded-full bg-[#D9541E] hover:bg-[#BF4615] text-white font-bold text-[14px] shadow-md disabled:opacity-50 flex items-center gap-2 transition-all"
                >
                  {deleting ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                  <span>Confirm Delete</span>
                </motion.button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};
