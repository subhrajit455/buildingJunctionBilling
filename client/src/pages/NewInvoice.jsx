import React, { useState, useMemo, useRef, useEffect } from 'react';
import { useNavigate, useLocation, useParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Plus,
  Trash2,
  AlertCircle,
  Search,
  AlertTriangle,
  Receipt,
  UserPlus,
  PackagePlus,
  X,
  UserCheck,
  History,
  FileText,
} from 'lucide-react';
import api from '../lib/api';
import { formatCurrency, formatNumber, formatInputDate } from '../utils/format';
import Card, { CardBody, CardHeader } from '../components/ui/Card';
import Input from '../components/ui/Input';
import Select from '../components/ui/Select';
import SearchableSelect from '../components/ui/SearchableSelect';
import Button from '../components/ui/Button';
import Badge from '../components/ui/Badge';
import Spinner from '../components/ui/Spinner';
import CustomerModal from '../components/customers/CustomerModal';
import ProductModal from '../components/products/ProductModal';
import ManageUnitsModal from '../components/products/ManageUnitsModal';
import BillAttachmentUploader from '../components/bills/BillAttachmentUploader';
import BillAttachmentModal from '../components/bills/BillAttachmentModal';
import useUnsavedChanges from '../hooks/useUnsavedChanges';
import {
  calculateGstTotals,
  calculatePaymentBalances,
  round,
  roundBaseQty,
  sumRounded,
} from '../lib/money';

export const COMMON_UNITS = [
  'piece',
  'unit',
  'nos',
  'kg',
  'gram',
  'ton',
  'meter',
  'centimeter',
  'feet',
  'litre',
  'millilitre',
  'box',
  'packet',
  'set',
  'carton',
];

export default function NewInvoice() {
  const { id } = useParams();
  const isEditMode = Boolean(id);
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const { markDirty, confirmDiscard } = useUnsavedChanges();

  // Query existing sale for edit mode
  const { data: existingSaleResponse, isLoading: isSaleLoading } = useQuery({
    queryKey: ['sale', id],
    queryFn: async () => {
      const res = await api.get(`/sales/${id}`);
      return res.data?.data;
    },
    enabled: isEditMode,
  });

  const searchParams = new URLSearchParams(location.search);
  const modeParam = searchParams.get('mode');
  const sourceQuotation = location.state?.quotation || null;
  const isQuotationConversion = Boolean(sourceQuotation);

  const [invoiceMode, setInvoiceMode] = useState(() => {
    if (isQuotationConversion) return 'live';
    return modeParam === 'past' ? 'past' : 'live';
  });
  const [stockMode, setStockMode] = useState(() =>
    modeParam === 'past' ? 'NO_STOCK' : 'STOCK'
  );
  const isHistorical = invoiceMode === 'past';
  const [customInvoiceNo, setCustomInvoiceNo] = useState('');
  const [quotationId, setQuotationId] = useState(() => sourceQuotation?._id || '');

  // Modals state
  const [isCustomerModalOpen, setIsCustomerModalOpen] = useState(false);
  const [customerModalInitialName, setCustomerModalInitialName] = useState('');
  const [isProductModalOpen, setIsProductModalOpen] = useState(false);
  const [productModalInitialName, setProductModalInitialName] = useState('');
  const [productModalError, setProductModalError] = useState('');
  const [pendingProductRowId, setPendingProductRowId] = useState(null);
  const [managingUnitsProduct, setManagingUnitsProduct] = useState(null);
  const [pendingUnitRowId, setPendingUnitRowId] = useState(null);

  // Form State
  const [customerId, setCustomerId] = useState('');
  const [customerSearch, setCustomerSearch] = useState('');
  const [isCustomerSearchOpen, setIsCustomerSearchOpen] = useState(false);
  const customerDropdownRef = useRef(null);
  const isInitializedRef = useRef(false);

  const [date, setDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [notes, setNotes] = useState('');
  const [paidAmount, setPaidAmount] = useState(0);
  const [paymentMode, setPaymentMode] = useState('Cash');
  const [serverError, setServerError] = useState('');
  const [billAttachment, setBillAttachment] = useState(null);
  const [previewAttachment, setPreviewAttachment] = useState(null);

  // Product Search State for adding items
  const [productSearch, setProductSearch] = useState('');
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const searchContainerRef = useRef(null);

  // Items State
  // { rowId, productDoc, productId, productName, hsn, baseUnit, unit, factor, quantity, rate, gstRate }
  const [items, setItems] = useState([]);

  // Close search dropdowns on click outside
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (customerDropdownRef.current && !customerDropdownRef.current.contains(e.target)) {
        setIsCustomerSearchOpen(false);
      }
      if (searchContainerRef.current && !searchContainerRef.current.contains(e.target)) {
        setIsSearchOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Fetch Customers list
  const { data: customersResponse, isLoading: customersLoading } = useQuery({
    queryKey: ['customers'],
    queryFn: async () => {
      const res = await api.get('/customers', { params: { status: 'active', limit: 200 } });
      return res.data?.data || [];
    },
  });

  const customers = customersResponse || [];
  const selectedCustomer = customers.find((c) => c._id === customerId);

  // Filter customers for searchable combobox
  const filteredCustomers = useMemo(() => {
    if (!customerSearch.trim()) return customers;
    const q = customerSearch.trim().toLowerCase();
    return customers.filter(
      (c) =>
        c.name?.toLowerCase().includes(q) ||
        c.phone?.includes(q) ||
        c.gstin?.toLowerCase().includes(q)
    );
  }, [customers, customerSearch]);

  // Fetch all active products (for row selects)
  const { data: allProductsData } = useQuery({
    queryKey: ['products', 'active'],
    queryFn: async () => {
      const res = await api.get('/products', { params: { status: 'active', limit: 200 } });
      return res.data?.data || [];
    },
  });

  const allProducts = allProductsData || [];

  // Pre-fill fields if opened from a quotation
  useEffect(() => {
    if (sourceQuotation && allProducts.length > 0) {
      setQuotationId(sourceQuotation._id);
      if (sourceQuotation.customer?._id || sourceQuotation.customer) {
        setCustomerId(sourceQuotation.customer?._id || sourceQuotation.customer);
      }
      if (sourceQuotation.customerSnapshot?.name) {
        setCustomerSearch(sourceQuotation.customerSnapshot.name);
      }
      if (sourceQuotation.notes) {
        setNotes(sourceQuotation.notes);
      }

      if (sourceQuotation.items?.length > 0) {
        const loadedItems = sourceQuotation.items.map((it) => {
          const prod = allProducts.find(
            (p) => p._id.toString() === (it.product?._id || it.product).toString()
          );
          return {
            rowId: Math.random(),
            productDoc: prod || null,
            productId: it.product?._id || it.product,
            productName: it.productName,
            description: it.description || it.productName || '',
            hsn: it.hsn || '',
            baseUnit: prod?.baseUnit || it.unit,
            unit: it.unit,
            factor: it.factor || 1,
            quantity: it.quantity,
            discount: it.discount ?? 0,
            rate: it.rate,
            gstRate: it.gstRate,
            costRate: it.costAtSale ?? '',
          };
        });
        setItems(loadedItems);
      }
    }
  }, [sourceQuotation, allProducts]);

  // Pre-fill fields if opened in edit mode (runs once upon initial fetch)
  useEffect(() => {
    if (existingSaleResponse && !isInitializedRef.current) {
      isInitializedRef.current = true;
      if (existingSaleResponse.customer?._id || existingSaleResponse.customer) {
        setCustomerId(existingSaleResponse.customer?._id || existingSaleResponse.customer);
      }
      const custName =
        existingSaleResponse.customerSnapshot?.name ||
        existingSaleResponse.customer?.name ||
        '';
      setCustomerSearch(custName);
      if (existingSaleResponse.date) {
        setDate(formatInputDate(existingSaleResponse.date));
      }
      setNotes(existingSaleResponse.notes || '');
      setPaidAmount(existingSaleResponse.paidAmount ?? 0);
      setPaymentMode(existingSaleResponse.paymentMode || 'Cash');
      setInvoiceMode(existingSaleResponse.isHistorical ? 'past' : 'live');
      setStockMode(existingSaleResponse.stockMode || 'STOCK');
      if (existingSaleResponse.invoiceNo) {
        setCustomInvoiceNo(existingSaleResponse.invoiceNo);
      }
      if (existingSaleResponse.billAttachment?.fileUrl) {
        setBillAttachment(existingSaleResponse.billAttachment);
      }

      if (existingSaleResponse.items?.length > 0) {
        const loadedItems = existingSaleResponse.items.map((it) => {
          const prod = allProducts.find(
            (p) => p._id.toString() === (it.product?._id || it.product || it.productId)?.toString()
          );
          return {
            rowId: Math.random(),
            productDoc: prod || null,
            productId: it.product?._id || it.product || it.productId || '',
            productName: it.productName || prod?.name || '',
            description: it.description || it.productName || prod?.name || '',
            hsn: it.hsn || prod?.hsn || '',
            baseUnit: prod?.baseUnit || it.unit || 'piece',
            unit: it.unit || 'piece',
            factor: it.factor || 1,
            quantity: it.qty ?? it.quantity,
            discount: it.discount ?? 0,
            rate: it.rate,
            gstRate: it.gstRate ?? prod?.gstRate ?? 18,
            costRate: it.costAtSale ?? '',
          };
        });
        setItems(loadedItems);
      }
    }
  }, [existingSaleResponse, allProducts]);

  // Fetch Business Settings (for state comparison)
  const { data: settingsData } = useQuery({
    queryKey: ['settings'],
    queryFn: async () => {
      const res = await api.get('/settings');
      return res.data?.data;
    },
  });

  const businessState = settingsData?.state || '';

  // Determine GST type based on customer state vs business state
  const isInterState = useMemo(() => {
    if (!selectedCustomer?.state || !businessState) return false;
    return (
      selectedCustomer.state.trim().toLowerCase() !==
      businessState.trim().toLowerCase()
    );
  }, [selectedCustomer, businessState]);

  // Product search query
  const { data: searchResultsData, isLoading: searchLoading } = useQuery({
    queryKey: ['products-search', productSearch],
    queryFn: async () => {
      const res = await api.get('/products/search', {
        params: { q: productSearch },
      });
      return res.data?.data || [];
    },
    enabled: isSearchOpen || productSearch.length > 0,
  });

  const searchResults = searchResultsData || [];

  // Create Product Mutation
  const createProductMutation = useMutation({
    mutationFn: async (payload) => {
      const res = await api.post('/products', payload);
      return res.data?.data;
    },
    onSuccess: (newProd) => {
      queryClient.invalidateQueries({ queryKey: ['products'] });
      queryClient.invalidateQueries({ queryKey: ['products-search'] });
      setIsProductModalOpen(false);
      setProductModalError('');
      setProductModalInitialName('');

      if (pendingProductRowId) {
        handleProductChange(pendingProductRowId, newProd._id, newProd);
        setPendingProductRowId(null);
      } else {
        handleSelectProduct(newProd);
      }
    },
    onError: (err) => {
      setProductModalError(
        err.response?.data?.message || err.message || 'Failed to create product'
      );
    },
  });

  // Set of product IDs already in line items (to prevent duplicates)
  const selectedProductIds = useMemo(() => {
    return new Set(items.map((it) => it.productId).filter(Boolean));
  }, [items]);

  const hasIncompleteRow = items.some((item) =>
    stockMode === 'STOCK' && !isHistorical
      ? !item.productId
      : !(item.description || item.productName || item.productDoc?.name || '').trim()
  );

  // Auto-initialize 1 empty row for typing if in past bill mode and no items
  useEffect(() => {
    if (isHistorical && items.length === 0) {
      setItems([
        {
          rowId: Date.now() + Math.random(),
          productDoc: null,
          productId: '',
          productName: '',
          description: '',
          hsn: '',
          baseUnit: 'piece',
          unit: 'piece',
          factor: 1,
          quantity: 1,
          discount: 0,
          rate: 0,
          gstRate: 0,
          costRate: '',
        },
      ]);
    }
  }, [isHistorical]);

  // Add an empty line item row (for + Add Item button)
  const handleAddEmptyRow = () => {
    if (hasIncompleteRow) {
      setServerError(
        stockMode === 'STOCK' && !isHistorical
          ? 'Please select a product for the current row before adding another item.'
          : 'Please enter an item description for the current row before adding another item.'
      );
      return;
    }

    if (stockMode === 'STOCK' && !isHistorical) {
      const unselectedProducts = allProducts.filter(
        (p) => !selectedProductIds.has(p._id)
      );

      if (allProducts.length > 0 && unselectedProducts.length === 0) {
        setServerError('All available products have already been added to this invoice.');
        return;
      }
    }

    setServerError('');
    const newItem = {
      rowId: Date.now() + Math.random(),
      productDoc: null,
      productId: '',
      productName: '',
      description: '',
      hsn: '',
      baseUnit: 'piece',
      unit: 'piece',
      factor: 1,
      quantity: 1,
      discount: 0,
      rate: 0,
      gstRate: 0,
      costRate: '',
    };
    setItems((prev) => [...prev, newItem]);
  };

  // Add a specific product from search
  const handleSelectProduct = (prod) => {
    // If product is already added in the invoice, bump quantity on existing row instead of adding duplicate row
    const existingRow = items.find((it) => it.productId === prod._id);
    if (existingRow) {
      setItems((prev) =>
        prev.map((it) =>
          it.productId === prod._id
            ? { ...it, quantity: Number(it.quantity || 0) + 1 }
            : it
        )
      );
      setProductSearch('');
      setIsSearchOpen(false);
      setServerError('');
      return;
    }

    const defaultUnit =
      prod.units?.find(
        (u) => u.name.toLowerCase() === prod.baseUnit?.toLowerCase()
      ) || prod.units?.[0];

    const initialFactor = defaultUnit ? Number(defaultUnit.factor) : 1;
    const initialRate = defaultUnit?.sellingPrice || 0;

    const newItem = {
      rowId: Date.now() + Math.random(),
      productDoc: prod,
      productId: prod._id,
      productName: prod.name,
      description: prod.name,
      hsn: prod.hsn || '',
      baseUnit: prod.baseUnit,
      unit: defaultUnit ? defaultUnit.name : prod.baseUnit,
      factor: initialFactor,
      quantity: 1,
      discount: 0,
      rate: initialRate,
      gstRate: prod.gstRate ?? 18,
      costRate: '',
    };

    setItems((prev) => [...prev, newItem]);
    setProductSearch('');
    setIsSearchOpen(false);
    setServerError('');
  };

  // Handle product selection inside a row dropdown
  const handleProductChange = (rowId, selectedProductId, directProdDoc = null) => {
    if (selectedProductId === 'NEW_PRODUCT') {
      setPendingProductRowId(rowId);
      setProductModalInitialName('');
      setIsProductModalOpen(true);
      return;
    }

    // Check if product is already selected in another row (strictly prevent duplicates)
    const isDuplicate = stockMode === 'STOCK' && items.some(
      (it) => it.rowId !== rowId && it.productId === selectedProductId
    );
    if (selectedProductId && isDuplicate) {
      setServerError('This product is already in the invoice. Please adjust its quantity instead.');
      return;
    }
    setServerError('');

    const prod = directProdDoc || allProducts.find((p) => p._id === selectedProductId);

    setItems((prev) =>
      prev.map((item) => {
        if (item.rowId === rowId) {
          if (!prod) {
            return {
              ...item,
              productId: '',
              productName: stockMode === 'STOCK' ? '' : item.productName,
              description: stockMode === 'STOCK' ? '' : item.description,
              productDoc: null,
              hsn: stockMode === 'STOCK' ? '' : item.hsn,
              baseUnit: stockMode === 'STOCK' ? '' : item.baseUnit || 'piece',
              unit: stockMode === 'STOCK' ? '' : item.unit || 'piece',
              factor: 1,
              rate: stockMode === 'STOCK' ? 0 : item.rate,
            };
          }

          const defaultUnit =
            prod.units?.find(
              (u) => u.name.toLowerCase() === prod.baseUnit?.toLowerCase()
            ) || prod.units?.[0];

          const initialFactor = defaultUnit ? Number(defaultUnit.factor) : 1;
          const initialRate = defaultUnit?.sellingPrice || 0;

          return {
            ...item,
            productDoc: prod,
            productId: prod._id,
            productName: prod.name,
            description: item.description || prod.name,
            hsn: prod.hsn || '',
            baseUnit: prod.baseUnit,
            unit: defaultUnit ? defaultUnit.name : prod.baseUnit,
            factor: initialFactor,
            rate: initialRate,
            gstRate: prod.gstRate ?? 18,
          };
        }
        return item;
      })
    );
  };

  // Change unit on an item row
  const handleUnitChange = (rowId, newUnitName) => {
    if (newUnitName === '__ADD_UNIT__') {
      const currentItem = items.find((it) => it.rowId === rowId);
      const prod =
        currentItem?.productDoc ||
        allProducts.find((p) => p._id === currentItem?.productId);
      if (prod) {
        setManagingUnitsProduct(prod);
        setPendingUnitRowId(rowId);
      }
      return;
    }

    setItems((prev) =>
      prev.map((item) => {
        if (item.rowId === rowId) {
          const matchedUnit = item.productDoc?.units?.find(
            (u) => u.name.toLowerCase() === newUnitName.toLowerCase()
          );

          const newFactor = matchedUnit ? Number(matchedUnit.factor) : 1;
          const newRate =
            matchedUnit && matchedUnit.sellingPrice > 0
              ? matchedUnit.sellingPrice
              : item.rate;

          return {
            ...item,
            unit: newUnitName,
            factor: newFactor,
            rate: newRate,
          };
        }
        return item;
      })
    );
  };

  const handleUnitsSaved = (updatedProduct, newUnitName) => {
    queryClient.invalidateQueries({ queryKey: ['products'] });
    queryClient.invalidateQueries({ queryKey: ['products-search'] });
    queryClient.invalidateQueries({ queryKey: ['inventory'] });

    setItems((prev) =>
      prev.map((item) => {
        if (item.productId === updatedProduct._id) {
          const isTargetRow = item.rowId === pendingUnitRowId;
          const targetUnitName =
            isTargetRow && newUnitName ? newUnitName : item.unit;
          const matchedUnit =
            updatedProduct.units?.find(
              (u) => u.name.toLowerCase() === targetUnitName?.toLowerCase()
            ) || updatedProduct.units?.[0];

          return {
            ...item,
            productDoc: updatedProduct,
            unit: matchedUnit ? matchedUnit.name : item.unit,
            factor: matchedUnit ? Number(matchedUnit.factor) : item.factor,
            rate:
              isTargetRow && matchedUnit && matchedUnit.sellingPrice > 0
                ? matchedUnit.sellingPrice
                : item.rate,
          };
        }
        return item;
      })
    );
    setManagingUnitsProduct(null);
    setPendingUnitRowId(null);
  };

  const handleFieldChange = (rowId, field, value) => {
    setItems((prev) =>
      prev.map((item) => {
        if (item.rowId === rowId) {
          return {
            ...item,
            [field]: value,
          };
        }
        return item;
      })
    );
  };

  const handleRemoveItem = (rowId) => {
    setItems((prev) => prev.filter((item) => item.rowId !== rowId));
  };

  const handleStockModeChange = (nextMode) => {
    if (nextMode === stockMode) return;
    if (
      items.length > 0 &&
      !window.confirm('Switching invoice mode will clear all current line items. Continue?')
    ) {
      return;
    }

    setItems([]);
    setStockMode(nextMode);
    setServerError('');
  };

  const handleInvoiceModeChange = (nextMode) => {
    if (nextMode === 'past' && stockMode === 'STOCK') {
      if (
        items.length > 0 &&
        !window.confirm('Recording a past bill will clear current line items. Continue?')
      ) {
        return;
      }
      setItems([]);
      setStockMode('NO_STOCK');
    }
    setInvoiceMode(nextMode);
  };

  // Aggregated required base quantity per product (to flag stock warnings across rows)
  const productStockAggregation = useMemo(() => {
    const agg = {};
    if (stockMode !== 'STOCK' || isHistorical) return agg;
    for (const item of items) {
      if (!item.productId) continue;
      const qty = Number(item.quantity) || 0;
      const factor = Number(item.factor) || 1;
      const baseQty = roundBaseQty(qty * factor);
      agg[item.productId] = roundBaseQty((agg[item.productId] || 0) + baseQty);
    }
    return agg;
  }, [items, stockMode, isHistorical]);

  // Calculate every line through the shared client money module.
  const calculatedItems = useMemo(() => {
    const calculation = calculateGstTotals({
      items: items.map((item) => ({
        ...item,
        quantity: Number(item.quantity) || 0,
        rate: Number(item.rate) || 0,
        discount: Number(item.discount) || 0,
        gstRate: Number(item.gstRate) || 0,
      })),
      customerState: selectedCustomer?.state,
      businessState,
    });

    return calculation.items.map((item) => {
      const baseQtyNeeded = roundBaseQty(
        (Number(item.quantity) || 0) * (Number(item.factor) || 1)
      );
      const totalProductNeeded = item.productId ? (productStockAggregation[item.productId] || 0) : 0;
      const available = item.productDoc?.currentStock || 0;
      const exceedsStock =
        stockMode === 'STOCK' &&
        !isHistorical &&
        item.productId &&
        totalProductNeeded > available;

      return {
        ...item,
        description: item.description || item.productName || item.productDoc?.name || '',
        taxable: item.taxableAmount,
        gst: item.gstAmount,
        total: item.lineTotal,
        baseQtyNeeded,
        available,
        exceedsStock,
      };
    });
  }, [items, productStockAggregation, isHistorical, stockMode, selectedCustomer, businessState]);

  // Keep incomplete rows out of totals, but retain them for inline validation.
  const validItems = useMemo(() => {
    return calculatedItems.filter(
      (item) =>
        (item.productId || item.description.trim()) &&
        Number(item.quantity) > 0
    );
  }, [calculatedItems]);

  const subtotal = sumRounded(validItems.map((item) => item.taxableAmount));
  const cgst = sumRounded(validItems.map((item) => item.cgst));
  const sgst = sumRounded(validItems.map((item) => item.sgst));
  const igst = sumRounded(validItems.map((item) => item.igst));
  const totalGst = sumRounded([cgst, sgst, igst]);
  const grandTotal = sumRounded(validItems.map((item) => item.lineTotal));
  const paymentBalances = calculatePaymentBalances({
    grandTotal,
    paidAmount,
    customerBalance: selectedCustomer?.currentBalance,
  });
  const parsedPaidAmount = paymentBalances.paidAmount;
  const advanceToApply = paymentBalances.advanceToApply;
  const effectiveBalanceDue = paymentBalances.balanceDue;

  // Validation to save: a customer and at least one item with valid product & quantity > 0
  const hasValidCustomer = Boolean(customerId);
  const hasItems = validItems.length > 0;
  const hasAnyStockError =
    stockMode === 'STOCK' && !isHistorical && validItems.some((item) => item.exceedsStock);
  const hasInvalidDiscount = validItems.some((item) => !item.discountValid);
  const canSave =
    hasValidCustomer && hasItems && !hasAnyStockError && !hasInvalidDiscount;

  // Mutation to create sale
  const createSaleMutation = useMutation({
    mutationFn: async (payload) => {
      const res = await api.post('/sales', payload);
      return res.data;
    },
    onSuccess: (data) => {
      // Invalidate relevant queries
      queryClient.invalidateQueries({ queryKey: ['sales'] });
      queryClient.invalidateQueries({ queryKey: ['quotations'] });
      if (quotationId) {
        queryClient.invalidateQueries({ queryKey: ['quotation', quotationId] });
      }
      queryClient.invalidateQueries({ queryKey: ['products'] });
      queryClient.invalidateQueries({ queryKey: ['inventory'] });
      queryClient.invalidateQueries({ queryKey: ['customers'] });
      queryClient.invalidateQueries({ queryKey: ['customer-ledger'] });
      queryClient.invalidateQueries({ queryKey: ['ledgers'] });

      const newId = data.data?._id;
      if (newId) {
        navigate(`/billing/${newId}`);
      } else {
        navigate('/billing');
      }
    },
    onError: (err) => {
      setServerError(
        err.response?.data?.message || err.message || 'Failed to create sale invoice'
      );
    },
  });

  // Mutation to update sale in edit mode
  const updateSaleMutation = useMutation({
    mutationFn: async (payload) => {
      const res = await api.put(`/sales/${id}`, payload);
      return res.data;
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['sales'] });
      queryClient.invalidateQueries({ queryKey: ['sale', id] });
      queryClient.invalidateQueries({ queryKey: ['products'] });
      queryClient.invalidateQueries({ queryKey: ['inventory'] });
      queryClient.invalidateQueries({ queryKey: ['customers'] });
      queryClient.invalidateQueries({ queryKey: ['customer-ledger'] });
      queryClient.invalidateQueries({ queryKey: ['ledgers'] });

      navigate(`/billing/${id}`);
    },
    onError: (err) => {
      setServerError(
        err.response?.data?.message || err.message || 'Failed to update sale invoice'
      );
    },
  });

  const isSubmitting = createSaleMutation.isPending || updateSaleMutation.isPending;

  const handleSaveInvoice = (e) => {
    e.preventDefault();
    setServerError('');

    if (!hasValidCustomer) {
      setServerError('Please select or add a customer');
      return;
    }
    if (!hasItems) {
      setServerError('Please add at least one line item with a selected product/name and quantity > 0');
      return;
    }
    if (stockMode === 'STOCK' && !isHistorical && hasAnyStockError) {
      setServerError('One or more line items exceed currently available inventory stock');
      return;
    }
    if (hasInvalidDiscount) {
      setServerError('A line discount cannot exceed that line amount');
      return;
    }
    if (parsedPaidAmount > grandTotal) {
      setServerError(`Paid amount cannot exceed grand total (${formatCurrency(grandTotal)})`);
      return;
    }

    const payload = {
      customerId,
      customerName: customerSearch.trim() || selectedCustomer?.name || undefined,
      date,
      stockMode,
      items: validItems.map((it) => ({
        productId: it.productId || undefined,
        productName: it.productName || it.description || it.productDoc?.name || '',
        description: it.description || it.productName || it.productDoc?.name || '',
        hsn: it.hsn || '',
        unit: it.unit || 'piece',
        quantity: Number(it.quantity),
        qty: Number(it.quantity),
        rate: round(it.rate),
        discount: round(it.discount),
        gstRate: Number(it.gstRate || 0),
        gstPercent: Number(it.gstRate || 0),
        costRate:
          stockMode === 'NO_STOCK' && it.costRate !== '' && it.costRate != null
            ? round(it.costRate)
            : null,
      })),
      paidAmount: parsedPaidAmount,
      paymentMode: parsedPaidAmount > 0 ? paymentMode : 'Cash',
      notes: notes.trim(),
      quotationId: quotationId || undefined,
      isHistorical,
      invoiceNo: isHistorical && customInvoiceNo.trim() ? customInvoiceNo.trim() : undefined,
      billAttachment: isHistorical ? (billAttachment || null) : undefined,
    };

    if (isEditMode) {
      updateSaleMutation.mutate(payload);
    } else {
      createSaleMutation.mutate(payload);
    }
  };

  if (isEditMode && isSaleLoading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Spinner size="lg" className="text-primary" />
      </div>
    );
  }

  return (
    <div
      className="mx-auto w-full max-w-[1240px] space-y-6 pb-12"
      onClickCapture={markDirty}
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Button
            variant="ghost"
            size="sm"
            onClick={() =>
              confirmDiscard(() => navigate(isEditMode ? `/billing/${id}` : '/billing'))
            }
            className="text-muted hover:text-text p-1.5"
          >
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-text">
              {isEditMode
                ? `Edit Invoice ${existingSaleResponse?.invoiceNo || ''}`
                : isHistorical
                ? 'Record Past Customer Bill'
                : 'New GST Invoice'}
            </h1>
            <p className="text-sm text-muted">
              {isEditMode
                ? 'Modify line items, quantities, pricing, or payment details.'
                : isHistorical
                ? 'Record past customer transactions without deducting inventory.'
                : 'Select customer, add products, verify tax split, and save.'}
            </p>
          </div>
        </div>
      </div>

      {!isHistorical && (
        <div className="grid max-w-xl grid-cols-1 gap-2 sm:grid-cols-2" role="group" aria-label="Invoice stock mode">
          {[
            { value: 'STOCK', title: 'Sale from stock', helper: 'Reduces inventory' },
            { value: 'NO_STOCK', title: 'Sale without stock', helper: 'Does not change inventory' },
          ].map((mode) => (
            <button
              key={mode.value}
              type="button"
              aria-pressed={stockMode === mode.value}
              onClick={() => handleStockModeChange(mode.value)}
              className={`min-h-[56px] rounded-lg border px-4 py-2 text-left transition-colors focus:outline-none focus:ring-2 focus:ring-primary ${
                stockMode === mode.value
                  ? 'border-primary bg-primary-light/30 text-text shadow-xs'
                  : 'border-border bg-card text-text hover:bg-primary-light/20'
              }`}
            >
              <span className="block text-sm font-semibold">{mode.title}</span>
              <span className="block text-xs text-muted">{mode.helper}</span>
            </button>
          ))}
        </div>
      )}

      {/* Mode Switcher Tabs (Hidden when converting from quotation or editing) */}
      {!isQuotationConversion && !isEditMode && (
        <div className="flex rounded-lg border border-border bg-card p-1 gap-1 shadow-xs max-w-xl">
          <button
            type="button"
            onClick={() => handleInvoiceModeChange('live')}
            className={`flex-1 flex items-center justify-center gap-2 px-3 py-2 text-xs sm:text-sm font-semibold rounded-md transition-all ${
              invoiceMode === 'live'
                ? 'bg-primary text-on-primary shadow-xs'
                : 'text-muted hover:text-text hover:bg-surface'
            }`}
          >
            <Receipt className="h-4 w-4" />
            <span>Live Sale Invoice</span>
          </button>
          <button
            type="button"
            onClick={() => handleInvoiceModeChange('past')}
            className={`flex-1 flex items-center justify-center gap-2 px-3 py-2 text-xs sm:text-sm font-semibold rounded-md transition-all ${
              invoiceMode === 'past'
                ? 'bg-primary text-on-primary shadow-xs'
                : 'text-muted hover:text-text hover:bg-surface'
            }`}
          >
            <History className="h-4 w-4" />
            <span>Old Customer Past Bill</span>
          </button>
        </div>
      )}

      {/* Past Bill Mode Info Banner */}
      {isHistorical && (
        <div className="rounded-lg border border-warning/30 bg-warning-soft/80 p-3.5 text-xs text-warning-foreground flex items-start gap-3 shadow-xs">
          <History className="h-5 w-5 text-warning flex-shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-bold text-sm text-warning-foreground">Past Record Mode (No Inventory Deduction)</p>
            <p>
              This invoice records historical transactions for the specified date. Products, quantities, rates, and GST are posted to the customer's ledger statement, but <strong>inventory will NOT be checked or deducted</strong>.
            </p>
          </div>
        </div>
      )}

      {sourceQuotation && (
        <div className="flex items-center justify-between rounded-lg border border-primary/30 bg-primary-light/70 p-3.5 text-xs text-text">
          <div className="flex items-center gap-2">
            <span className="font-bold">Converting from Quotation:</span>
            <span className="font-semibold text-primary">{sourceQuotation.quotationNo}</span>
            <span className="text-muted">({sourceQuotation.customerSnapshot?.name})</span>
          </div>
          <span className="text-muted text-[11px]">
            Quotation will be marked as converted automatically upon saving.
          </span>
        </div>
      )}

      {serverError && (
        <div className="flex items-start gap-2.5 rounded border border-danger/30 bg-danger-soft p-4 text-sm text-danger">
          <AlertCircle className="h-5 w-5 flex-shrink-0 mt-0.5" />
          <div className="flex-1 font-medium">{serverError}</div>
        </div>
      )}

      <form
        onSubmit={handleSaveInvoice}
        onChangeCapture={markDirty}
        className="space-y-6"
      >
        {/* Customer & Invoice Meta Details */}
        <Card>
          <CardHeader>
            <h2 className="text-sm font-semibold text-text">Customer &amp; Date Details</h2>
          </CardHeader>
          <CardBody className="space-y-4">
            <div className={`grid grid-cols-1 gap-4 ${isHistorical ? 'sm:grid-cols-4' : 'sm:grid-cols-3'}`}>
              {/* Customer Searchable Selector */}
              <div className="sm:col-span-2">
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-sm font-medium text-text">
                    Customer / Business <span className="text-danger">*</span>
                  </label>
                  {!isEditMode && (
                    <button
                      type="button"
                      onClick={() => {
                        setCustomerModalInitialName(customerSearch.trim());
                        setIsCustomerModalOpen(true);
                      }}
                      className="text-xs font-semibold text-primary hover:text-primary-hover flex items-center gap-1"
                    >
                      <UserPlus className="h-3 w-3" />
                      <span>+ Add Customer</span>
                    </button>
                  )}
                </div>

                <div ref={customerDropdownRef} className="relative">
                  {isEditMode ? (
                    <div className="flex items-center justify-between p-3 rounded-lg border border-border bg-surface/75">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center gap-2">
                          <p className="font-bold text-text text-sm">
                            {customerSearch || selectedCustomer?.name || existingSaleResponse?.customerSnapshot?.name || existingSaleResponse?.customer?.name || 'Customer'}
                          </p>
                          <span className="text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded bg-surface text-text">
                            Read Only
                          </span>
                          {(selectedCustomer?.gstin || existingSaleResponse?.customerSnapshot?.gstin) && (
                            <span className="text-[11px] font-mono bg-surface/80 text-text px-1.5 py-0.5 rounded">
                              GSTIN: {selectedCustomer?.gstin || existingSaleResponse?.customerSnapshot?.gstin}
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
                          {(selectedCustomer?.phone || existingSaleResponse?.customerSnapshot?.phone) && (
                            <span>Phone: <strong>{selectedCustomer?.phone || existingSaleResponse?.customerSnapshot?.phone}</strong></span>
                          )}
                          <span>
                            State: <strong>{selectedCustomer?.state || existingSaleResponse?.customerSnapshot?.state || 'Local / Intra-state'}</strong>
                          </span>
                        </div>
                      </div>
                    </div>
                  ) : selectedCustomer ? (
                    <div className="flex items-center justify-between p-3 rounded-lg border border-border bg-surface/80">
                      <div className="min-w-0 flex-1 space-y-2">
                        <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                          <div className="flex-1">
                            <input
                              type="text"
                              value={customerSearch || selectedCustomer.name}
                              onChange={(e) => setCustomerSearch(e.target.value)}
                              placeholder="Customer / Business Name"
                              className="w-full font-bold text-text text-sm rounded border border-border bg-card px-2.5 py-1.5 focus:border-primary focus:outline-none"
                              title="Customer / Business Name (editable)"
                              required
                            />
                          </div>
                          <div className="flex items-center gap-1.5">
                            {selectedCustomer.gstin && (
                              <span className="text-[11px] font-mono bg-surface/80 text-text px-1.5 py-0.5 rounded">
                                {selectedCustomer.gstin}
                              </span>
                            )}
                            <Button
                              type="button"
                              variant="secondary"
                              size="sm"
                              onClick={() => {
                                setCustomerId('');
                                setCustomerSearch('');
                                setIsCustomerSearchOpen(true);
                              }}
                              className="text-xs h-8 px-2.5 whitespace-nowrap"
                            >
                              Switch Customer
                            </Button>
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
                          {selectedCustomer.phone && (
                            <span>Phone: <strong>{selectedCustomer.phone}</strong></span>
                          )}
                          <span>
                            State: <strong>{selectedCustomer.state || 'Local / Intra-state'}</strong>
                          </span>
                          <span>
                            Balance:{' '}
                            <strong
                              className={
                                Number(selectedCustomer.currentBalance) > 0
                                  ? 'text-danger'
                                  : Number(selectedCustomer.currentBalance) < 0
                                  ? 'text-success'
                                  : 'text-muted'
                              }
                            >
                              {formatCurrency(Math.abs(selectedCustomer.currentBalance || 0))}{' '}
                              {Number(selectedCustomer.currentBalance) > 0
                                ? '(Owes)'
                                : Number(selectedCustomer.currentBalance) < 0
                                ? '(Advance)'
                                : '(Settled)'}
                            </strong>
                          </span>
                          <span>• Tax: <strong className="text-text">{isInterState ? 'IGST (Inter-state)' : 'CGST + SGST (Intra-state)'}</strong></span>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div>
                      <Input
                        placeholder="Type to search customer by name, phone, or GSTIN..."
                        value={customerSearch}
                        onFocus={() => setIsCustomerSearchOpen(true)}
                        onChange={(e) => {
                          setCustomerSearch(e.target.value);
                          setIsCustomerSearchOpen(true);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            if (filteredCustomers.length > 0) {
                              setCustomerId(filteredCustomers[0]._id);
                              setIsCustomerSearchOpen(false);
                              setCustomerSearch('');
                            } else if (customerSearch.trim()) {
                              setCustomerModalInitialName(customerSearch.trim());
                              setIsCustomerModalOpen(true);
                              setIsCustomerSearchOpen(false);
                            }
                          } else if (e.key === 'Escape') {
                            setIsCustomerSearchOpen(false);
                          }
                        }}
                        rightElement={
                          <div className="flex items-center gap-1 text-muted">
                            <Search className="h-4 w-4" />
                          </div>
                        }
                      />

                      {/* Dropdown list of matching customers */}
                      {isCustomerSearchOpen && (
                        <div className="absolute left-0 right-0 top-full z-50 mt-1 max-h-60 overflow-y-auto rounded-lg border border-border bg-card p-1 shadow-lg">
                          {customersLoading ? (
                            <div className="p-3 text-center text-xs text-muted">
                              Loading customers...
                            </div>
                          ) : filteredCustomers.length === 0 ? (
                            <div className="p-3 text-center text-xs text-muted space-y-2">
                              <p>
                                {customerSearch
                                  ? `No customer matches "${customerSearch}"`
                                  : 'No active customers registered yet'}
                              </p>
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                onClick={() => {
                                  setCustomerModalInitialName(customerSearch.trim());
                                  setIsCustomerModalOpen(true);
                                  setIsCustomerSearchOpen(false);
                                }}
                                className="w-full gap-1.5 text-xs justify-center"
                              >
                                <UserPlus className="h-3.5 w-3.5 text-primary" />
                                <span>
                                  Add new customer {customerSearch ? `"${customerSearch}"` : ''}
                                </span>
                              </Button>
                            </div>
                          ) : (
                            <>
                              <div className="px-2 py-1 text-[11px] font-semibold text-muted uppercase flex items-center justify-between">
                                <span>Select Customer ({filteredCustomers.length})</span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setCustomerModalInitialName(customerSearch.trim());
                                    setIsCustomerModalOpen(true);
                                    setIsCustomerSearchOpen(false);
                                  }}
                                  className="text-primary hover:underline text-[11px] font-semibold flex items-center gap-1"
                                >
                                  <Plus className="h-3 w-3" />
                                  <span>New Customer</span>
                                </button>
                              </div>
                              {filteredCustomers.map((c) => (
                                <button
                                  key={c._id}
                                  type="button"
                                  onClick={() => {
                                    setCustomerId(c._id);
                                    setIsCustomerSearchOpen(false);
                                    setCustomerSearch('');
                                  }}
                                  className="w-full text-left rounded px-3 py-2 text-xs hover:bg-surface transition-colors flex items-center justify-between group"
                                >
                                  <div>
                                    <p className="font-semibold text-text group-hover:text-primary transition-colors">
                                      {c.name}
                                    </p>
                                    <p className="text-[11px] text-muted">
                                      {c.phone ? `Phone: ${c.phone}` : 'No phone'} • State:{' '}
                                      {c.state || 'Same State'}
                                    </p>
                                  </div>
                                  <div className="text-right">
                                    <span
                                      className={`font-semibold tabular-nums ${
                                        Number(c.currentBalance) > 0
                                          ? 'text-danger'
                                          : Number(c.currentBalance) < 0
                                          ? 'text-success'
                                          : 'text-muted'
                                      }`}
                                    >
                                      {formatCurrency(Math.abs(c.currentBalance || 0))}
                                    </span>
                                    <span className="block text-[10px] text-muted">
                                      {Number(c.currentBalance) > 0
                                        ? 'Owes'
                                        : Number(c.currentBalance) < 0
                                        ? 'Advance'
                                        : 'Settled'}
                                    </span>
                                  </div>
                                </button>
                              ))}
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Date */}
              <div className="sm:col-span-1">
                <Input
                  label={isHistorical ? 'Past Bill Date' : 'Invoice Date'}
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  disabled={isEditMode}
                  readOnly={isEditMode}
                  className={isEditMode ? 'bg-surface cursor-not-allowed text-muted font-medium' : ''}
                  required
                />
                {isEditMode && (
                  <p className="text-[10px] text-muted mt-1">Date is locked in edit mode</p>
                )}
              </div>

              {/* Bill / Invoice No (Historical past records) */}
              {isHistorical && (
                <div className="sm:col-span-1">
                  <Input
                    label="Bill / Invoice No (Optional)"
                    placeholder="e.g. BILL-104 (or auto)"
                    value={customInvoiceNo}
                    onChange={(e) => setCustomInvoiceNo(e.target.value)}
                  />
                  <p className="text-[10px] text-muted mt-1 truncate" title="Leave blank to auto-generate counter invoice number">
                    Blank = auto-generate
                  </p>
                </div>
              )}
            </div>
          </CardBody>
        </Card>

        {/* Original Bill Document / Image Attachment (Optional for Past Bills) */}
        {isHistorical && (
          <Card>
            <CardHeader className="py-3 px-4 bg-surface border-b border-border">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <FileText className="h-4 w-4 text-primary" />
                  <h2 className="text-xs font-bold uppercase tracking-wider text-text">
                    Original Bill Attachment (Optional)
                  </h2>
                </div>
                <Badge variant="warning" size="sm" className="text-[10px] font-semibold">
                  VaisBucket Storage
                </Badge>
              </div>
            </CardHeader>
            <CardBody className="p-4">
              <p className="text-xs text-muted mb-3">
                Upload a photo, scanned copy, or PDF of the physical bill for historical record-keeping. You can view or download it anytime later.
              </p>
              <BillAttachmentUploader
                attachment={billAttachment}
                onAttachmentChange={(att) => setBillAttachment(att)}
                onViewAttachment={(att) => setPreviewAttachment(att)}
              />
            </CardBody>
          </Card>
        )}

        {/* Product Search & Line Items */}
        <Card>
          <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-text">
                {stockMode === 'NO_STOCK' || isHistorical
                  ? 'Line Items (No Inventory Change)'
                  : 'Line Items'}
              </h2>
              <p className="text-xs text-muted">
                {stockMode === 'NO_STOCK' || isHistorical
                  ? 'Choose an optional catalog product or enter an item description. Inventory will not change.'
                  : 'Add products to the invoice via search or the Add Item button.'}
              </p>
            </div>

            {/* Combined Search + Add Icon Action Bar */}
            <div className="flex items-center gap-2 w-full sm:w-auto">
              {stockMode === 'NO_STOCK' || isHistorical ? (
                <Button
                  type="button"
                  variant="primary"
                  onClick={handleAddEmptyRow}
                  disabled={hasIncompleteRow}
                  className="gap-1.5 shrink-0"
                  title="Add a new line item row"
                >
                  <Plus className="h-4 w-4" />
                  <span>+ Add Item Row</span>
                </Button>
              ) : (
                <>
                  {/* Product Live Search Input with Dropdown */}
                  <div ref={searchContainerRef} className="relative w-full sm:w-72">
                <Input
                  placeholder="Type to search and add product..."
                  value={productSearch}
                  onFocus={() => setIsSearchOpen(true)}
                  onChange={(e) => {
                    setProductSearch(e.target.value);
                    setIsSearchOpen(true);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      if (searchResults.length > 0) {
                        handleSelectProduct(searchResults[0]);
                      } else if (productSearch.trim()) {
                        setProductModalInitialName(productSearch.trim());
                        setIsProductModalOpen(true);
                        setIsSearchOpen(false);
                      }
                    } else if (e.key === 'Escape') {
                      setIsSearchOpen(false);
                    }
                  }}
                  rightElement={
                    <button
                      type="button"
                      onClick={() => {
                        if (searchResults.length > 0) {
                          handleSelectProduct(searchResults[0]);
                        } else {
                          setIsSearchOpen(true);
                        }
                      }}
                      className="text-muted hover:text-text transition-colors p-1"
                      title="Search products"
                    >
                      <Search className="h-4 w-4" />
                    </button>
                  }
                />

                {/* Autocomplete Results Dropdown */}
                {isSearchOpen && (
                  <div className="absolute left-0 right-0 top-full z-50 mt-1 max-h-64 overflow-y-auto rounded-lg border border-border bg-card p-1 shadow-lg">
                    {searchLoading ? (
                      <div className="p-3 text-center text-xs text-muted">Searching products...</div>
                    ) : searchResults.length === 0 ? (
                      <div className="p-3 text-center text-xs text-muted space-y-2">
                        <p>{productSearch ? `No active products match "${productSearch}"` : 'No active products found'}</p>
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => {
                            setProductModalInitialName(productSearch.trim());
                            setIsProductModalOpen(true);
                            setIsSearchOpen(false);
                          }}
                          className="w-full gap-1.5 text-xs justify-center"
                        >
                          <Plus className="h-3.5 w-3.5 text-primary" />
                          <span>Create new product {productSearch ? `"${productSearch}"` : ''}</span>
                        </Button>
                      </div>
                    ) : (
                      <>
                        <div className="px-2 py-1 text-[11px] font-semibold text-muted uppercase">
                          Matching Products ({searchResults.length})
                        </div>
                        {searchResults.map((prod) => {
                          const isAlreadyAdded = selectedProductIds.has(prod._id);
                          const isSupplier = prod.sourceType === 'supplier';
                          const supplierName = prod.supplier?.name;
                          return (
                            <button
                              key={prod._id}
                              type="button"
                              onClick={() => handleSelectProduct(prod)}
                              className="w-full text-left rounded px-3 py-2 text-xs hover:bg-surface transition-colors flex items-center justify-between group"
                            >
                              <div>
                                <p className="font-semibold text-text group-hover:text-primary transition-colors flex items-center gap-1.5 flex-wrap">
                                  <span>{prod.name}</span>
                                  {isSupplier ? (
                                    <span className="text-[10px] font-normal text-text bg-surface border border-border rounded px-1.5 py-0.5">
                                      Supplier: {supplierName || 'Sourced'}
                                    </span>
                                  ) : (
                                    <span className="text-[10px] font-normal text-primary bg-primary-light border border-primary/30 rounded px-1.5 py-0.5">
                                      Self Stock
                                    </span>
                                  )}
                                  {isAlreadyAdded && (
                                    <span className="text-[10px] font-normal text-warning-foreground bg-warning-soft border border-warning/30 rounded px-1.5 py-0.5">
                                      In invoice (+1)
                                    </span>
                                  )}
                                </p>
                                <p className="text-[11px] text-muted">
                                  HSN: {prod.hsn || '—'}
                                </p>
                              </div>
                              <div className="text-right">
                                <span
                                  className={`font-medium ${
                                    prod.currentStock > 0 ? 'text-success' : 'text-danger'
                                  }`}
                                >
                                  {prod.currentStock} {prod.baseUnit}
                                </span>
                                <span className="block text-[10px] text-muted">in stock</span>
                              </div>
                            </button>
                          );
                        })}
                      </>
                    )}
                  </div>
                )}
              </div>

              {/* Add Item Icon Button */}
              <Button
                type="button"
                variant="primary"
                onClick={handleAddEmptyRow}
                disabled={hasIncompleteRow}
                className="gap-1.5 shrink-0"
                title={
                  hasIncompleteRow
                    ? 'Please select a product for the current row before adding another'
                    : 'Add a line item row'
                }
              >
                <Plus className="h-4 w-4" />
                <span className="hidden sm:inline">Add Item</span>
              </Button>
            </>
          )}
        </div>
          </CardHeader>

          <CardBody className="p-0 overflow-x-auto">
            {items.length === 0 ? (
              <div className="p-12 text-center text-sm text-muted space-y-4">
                <Receipt className="mx-auto h-8 w-8 text-muted mb-1" />
                <p className="max-w-md mx-auto text-xs text-muted">
                  {stockMode === 'NO_STOCK' || isHistorical
                    ? 'No items added yet. Click below to add an item.'
                    : 'No products added yet. Use the search box above to quickly find products, or click below to add a line item.'}
                </p>
                <div className="flex items-center justify-center gap-3 pt-1">
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    onClick={handleAddEmptyRow}
                    disabled={hasIncompleteRow}
                    className="gap-1.5"
                  >
                    <Plus className="h-4 w-4" />
                    <span>Add Line Item</span>
                  </Button>
                  {stockMode === 'STOCK' && !isHistorical && (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        setProductModalInitialName('');
                        setIsProductModalOpen(true);
                      }}
                      className="gap-1.5"
                    >
                      <PackagePlus className="h-4 w-4 text-primary" />
                      <span>New Product</span>
                    </Button>
                  )}
                </div>
              </div>
            ) : (
              <table className="w-full text-left text-sm text-text border-collapse">
                <thead className="border-b border-border bg-primary-light text-text text-xs font-semibold uppercase">
                  <tr>
                    <th className="px-4 py-3 min-w-[240px] text-left">Product</th>
                    <th className="px-4 py-3 min-w-[130px] text-left">Unit</th>
                    <th className="px-4 py-3 min-w-[110px] text-left">Quantity</th>
                    <th className="px-4 py-3 min-w-[130px] text-left">Rate</th>
                    <th className="px-4 py-3 min-w-[120px] text-left">Discount (₹)</th>
                    {stockMode === 'NO_STOCK' && (
                      <th className="px-4 py-3 min-w-[130px] text-left">Your cost (for profit)</th>
                    )}
                    <th className="px-4 py-3 min-w-[100px] text-left">GST %</th>
                    <th className="px-4 py-3 min-w-[120px] text-left">Amount</th>
                    <th className="px-3 py-3 w-12 text-center"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {calculatedItems.map((item) => {
                    const availableUnits = item.productDoc?.units || [];
                    const availableProductsForRow = allProducts.filter(
                      (product) =>
                        stockMode === 'NO_STOCK' ||
                        !selectedProductIds.has(product._id) ||
                        product._id === item.productId
                    );

                    return (
                      <tr key={item.rowId} className="align-top hover:bg-surface/50">
                        {/* Product Selector / Name */}
                        <td className="px-4 py-3">
                          {stockMode === 'NO_STOCK' || isHistorical ? (
                            <div className="space-y-2">
                              <SearchableSelect
                                name={`invoice-product-${item.rowId}`}
                                value={item.productId || ''}
                                onChange={(value) => handleProductChange(item.rowId, value)}
                                options={[
                                  { value: '', label: 'No catalog product (manual item)' },
                                  ...availableProductsForRow.map((product) => ({
                                    value: product._id,
                                    label: product.name,
                                  })),
                                ]}
                                getLabel={(option) => option.label}
                                getValue={(option) => option.value}
                                placeholder="Optional catalog product..."
                                selectOnly
                              />
                              <Input
                                placeholder="Item description"
                                value={item.description || item.productName || ''}
                                onChange={(e) =>
                                  handleFieldChange(item.rowId, 'description', e.target.value)
                                }
                                wrapperClassName="space-y-0"
                                className="text-sm font-semibold"
                                required={!item.productId}
                              />
                              <p className="text-xs text-muted">
                                Optional product link • Inventory remains unchanged
                              </p>
                            </div>
                          ) : (
                            <SearchableSelect
                              name={`invoice-product-${item.rowId}`}
                              value={item.productId || ''}
                              onChange={(value) => handleProductChange(item.rowId, value)}
                              options={availableProductsForRow.map((product) => ({
                                value: product._id,
                                label: `${product.name} (${formatNumber(product.currentStock)} ${product.baseUnit} available)`,
                              }))}
                              getLabel={(option) => option.label}
                              getValue={(option) => option.value}
                              placeholder="Search products and available stock..."
                              required
                              selectOnly
                              error={
                                item.exceedsStock
                                  ? `Exceeds stock: ${formatNumber(productStockAggregation[item.productId])} ${item.baseUnit} needed, ${formatNumber(item.available)} available.`
                                  : undefined
                              }
                            />
                          )}
                          {item.productDoc && stockMode === 'STOCK' && !isHistorical && (
                            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
                              <span className="text-muted">
                                Available: <strong>{formatNumber(item.available)} {item.baseUnit}</strong>
                              </span>
                              {item.hsn && <span className="text-muted">• HSN: {item.hsn}</span>}
                            </div>
                          )}
                        </td>

                        {/* Unit Select */}
                        <td className="px-4 py-3">
                          {!item.productId ? (
                            <Select
                              value={item.unit || 'piece'}
                              onChange={(e) => handleFieldChange(item.rowId, 'unit', e.target.value)}
                              wrapperClassName="space-y-0"
                            >
                              {COMMON_UNITS.map((u) => (
                                <option key={u} value={u}>
                                  {u}
                                </option>
                              ))}
                            </Select>
                          ) : (
                            <Select
                              value={item.unit}
                              onChange={(e) => handleUnitChange(item.rowId, e.target.value)}
                              placeholder="Select unit"
                              wrapperClassName="space-y-0"
                              disabled={!item.productId}
                              required
                            >
                              {availableUnits.map((u) => (
                                <option key={u.name} value={u.name}>
                                  {u.name} {u.factor !== 1 ? `(${u.factor} ${item.baseUnit})` : ''}
                                </option>
                              ))}
                              {item.productId && (
                                <option value="__ADD_UNIT__" className="font-semibold text-primary">
                                  + Add unit...
                                </option>
                              )}
                            </Select>
                          )}
                        </td>

                        {/* Quantity */}
                        <td className="px-4 py-3 text-left">
                          <Input
                            type="number"
                            step="any"
                            min="0.0001"
                            value={item.quantity}
                            onChange={(e) => handleFieldChange(item.rowId, 'quantity', e.target.value)}
                            wrapperClassName="space-y-0"
                            className="text-left"
                            disabled={stockMode === 'STOCK' && !isHistorical && !item.productId}
                            required
                          />
                        </td>

                        {/* Rate */}
                        <td className="px-4 py-3 text-left">
                          <Input
                            type="number"
                            step="any"
                            min="0"
                            value={item.rate}
                            onChange={(e) => handleFieldChange(item.rowId, 'rate', e.target.value)}
                            wrapperClassName="space-y-0"
                            className="text-left"
                            disabled={stockMode === 'STOCK' && !isHistorical && !item.productId}
                            required
                          />
                        </td>

                        {/* Fixed line discount */}
                        <td className="px-4 py-3 text-left">
                          <Input
                            type="number"
                            step="0.01"
                            min="0"
                            value={item.discount}
                            onChange={(e) => handleFieldChange(item.rowId, 'discount', e.target.value)}
                            wrapperClassName="space-y-0"
                            className="text-left"
                            disabled={stockMode === 'STOCK' && !isHistorical && !item.productId}
                          />
                          {!item.discountValid && (
                            <p className="mt-1 text-xs font-medium text-danger">
                              Discount cannot exceed line amount.
                            </p>
                          )}
                        </td>

                        {stockMode === 'NO_STOCK' && (
                          <td className="px-4 py-3 text-left">
                            <Input
                              type="number"
                              step="0.01"
                              min="0"
                              placeholder="Optional"
                              value={item.costRate}
                              onChange={(e) => handleFieldChange(item.rowId, 'costRate', e.target.value)}
                              wrapperClassName="space-y-0"
                              className="text-left"
                              aria-label={`Your cost for ${item.description || item.productName || 'item'} per ${item.unit || 'unit'}`}
                            />
                            <p className="mt-1 text-xs text-muted">Per {item.unit || 'unit'}</p>
                          </td>
                        )}

                        {/* GST % */}
                        <td className="px-4 py-3 text-left">
                          <Select
                            value={item.gstRate}
                            onChange={(e) => handleFieldChange(item.rowId, 'gstRate', Number(e.target.value))}
                            placeholder={null}
                            wrapperClassName="space-y-0"
                            disabled={stockMode === 'STOCK' && !isHistorical && !item.productId}
                          >
                            <option value={0}>0%</option>
                            <option value={5}>5%</option>
                            <option value={12}>12%</option>
                            <option value={18}>18%</option>
                            <option value={28}>28%</option>
                          </Select>
                        </td>

                        {/* Line Amount */}
                        <td className="px-4 py-3 text-left tabular-nums font-semibold">
                          <p className="text-text">{formatCurrency(item.total)}</p>
                          <p className="text-[11px] text-muted font-normal">
                            Tax: {formatCurrency(item.gst)}
                          </p>
                        </td>

                        {/* Remove */}
                        <td className="px-3 py-3 text-center">
                          <button
                            type="button"
                            onClick={() => handleRemoveItem(item.rowId)}
                            className="text-muted hover:text-danger p-1 rounded transition-colors"
                            title="Remove row"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </CardBody>
        </Card>

        {/* Invoice Summary & Payment Footer */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* Left Column: Notes */}
          <Card>
            <CardHeader>
              <h2 className="text-sm font-semibold text-text">Notes &amp; Remarks (Optional)</h2>
            </CardHeader>
            <CardBody>
              <textarea
                rows={4}
                className="w-full rounded border border-border bg-card px-3 py-2 text-sm text-text placeholder-muted focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors"
                placeholder="Additional instructions, delivery details, or terms..."
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </CardBody>
          </Card>

          {/* Right Column: Tax Breakdown, Grand Total & Payment */}
          <Card>
            <CardHeader>
              <h2 className="text-sm font-semibold text-text">Summary &amp; Settlement</h2>
            </CardHeader>
            <CardBody className="space-y-3">
              <div className="flex items-center justify-between text-sm text-muted">
                <span>Taxable Subtotal:</span>
                <span className="tabular-nums font-medium text-text">{formatCurrency(subtotal)}</span>
              </div>

              {isInterState ? (
                <div className="flex items-center justify-between text-sm text-muted">
                  <span>IGST (Inter-state):</span>
                  <span className="tabular-nums font-medium text-text">{formatCurrency(igst)}</span>
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between text-sm text-muted">
                    <span>CGST:</span>
                    <span className="tabular-nums font-medium text-text">{formatCurrency(cgst)}</span>
                  </div>
                  <div className="flex items-center justify-between text-sm text-muted">
                    <span>SGST:</span>
                    <span className="tabular-nums font-medium text-text">{formatCurrency(sgst)}</span>
                  </div>
                </>
              )}

              <div className="flex items-center justify-between border-t border-border pt-2 text-base font-bold text-text">
                <span>Grand Total:</span>
                <span className="tabular-nums text-primary text-lg">{formatCurrency(grandTotal)}</span>
              </div>

              {/* Fresh Payment Input */}
              <div className="pt-2">
                <Input
                  label="Fresh Cash / Payment Received Now (Optional)"
                  type="number"
                  step="any"
                  min="0"
                  max={grandTotal}
                  value={paidAmount}
                  onChange={(e) => setPaidAmount(e.target.value)}
                  className="text-left"
                />
                {Number(paidAmount) > 0 && (
                  <div className="mt-2">
                    <Select
                      label="Payment Mode"
                      value={paymentMode}
                      onChange={(e) => setPaymentMode(e.target.value)}
                      placeholder={null}
                      required
                    >
                      <option value="Cash">Cash</option>
                      <option value="UPI">UPI / QR</option>
                      <option value="Bank Transfer">Bank Transfer (NEFT/RTGS/IMPS)</option>
                      <option value="Cheque">Cheque</option>
                    </Select>
                  </div>
                )}
              </div>

              {/* Balance Due */}
              <div className="flex items-center justify-between rounded bg-surface p-3 text-sm">
                <span className="font-semibold text-text">Net Balance Due:</span>
                <span
                  className={`tabular-nums font-bold text-base ${
                    effectiveBalanceDue > 0 ? 'text-danger' : 'text-success'
                  }`}
                >
                  {formatCurrency(effectiveBalanceDue)}
                  {effectiveBalanceDue === 0 && advanceToApply > 0 && (
                    <span className="ml-1.5 text-xs font-normal text-primary block sm:inline">
                      (Settled via Advance)
                    </span>
                  )}
                </span>
              </div>

            </CardBody>
          </Card>
        </div>
        <div className="sticky bottom-0 z-20 flex justify-end rounded-lg border border-border bg-card/95 p-3 shadow-lg backdrop-blur">
          <Button
            type="submit"
            variant={isHistorical ? 'warning' : 'primary'}
            loading={isSubmitting}
            disabled={!canSave || isSubmitting}
            className="w-full sm:w-auto"
          >
            {isEditMode
              ? 'Update Invoice'
              : isHistorical
              ? 'Save Past Customer Bill'
              : 'Save & Generate Invoice'}
          </Button>
        </div>
      </form>

      {/* Customer Modal */}
      <CustomerModal
        isOpen={isCustomerModalOpen}
        initialName={customerModalInitialName}
        onClose={() => {
          setIsCustomerModalOpen(false);
          setCustomerModalInitialName('');
        }}
        onCustomerCreated={(newCust) => {
          queryClient.invalidateQueries({ queryKey: ['customers'] });
          queryClient.setQueryData(['customers'], (old = []) => [newCust, ...(Array.isArray(old) ? old : [])]);
          setCustomerId(newCust._id);
          setCustomerModalInitialName('');
        }}
        onSuccess={(newCust) => {
          queryClient.invalidateQueries({ queryKey: ['customers'] });
          queryClient.setQueryData(['customers'], (old = []) => [newCust, ...(Array.isArray(old) ? old : [])]);
          setCustomerId(newCust._id);
          setCustomerModalInitialName('');
        }}
      />

      {/* Product Modal */}
      <ProductModal
        isOpen={isProductModalOpen}
        initialName={productModalInitialName}
        onClose={() => {
          setIsProductModalOpen(false);
          setPendingProductRowId(null);
          setProductModalError('');
          setProductModalInitialName('');
        }}
        onSubmitProduct={(payload) => {
          createProductMutation.mutate(payload);
        }}
        isSubmitting={createProductMutation.isPending}
        serverError={productModalError}
      />

      {/* Manage Units Modal */}
      {managingUnitsProduct && (
        <ManageUnitsModal
          product={managingUnitsProduct}
          isOpen={Boolean(managingUnitsProduct)}
          onClose={() => {
            setManagingUnitsProduct(null);
            setPendingUnitRowId(null);
          }}
          onSaved={handleUnitsSaved}
        />
      )}
      {/* Bill Attachment Preview Modal */}
      <BillAttachmentModal
        isOpen={Boolean(previewAttachment)}
        onClose={() => setPreviewAttachment(null)}
        attachment={previewAttachment}
        invoiceNo={customInvoiceNo || 'DRAFT'}
      />
    </div>
  );
}
