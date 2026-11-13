import React, { useState, useMemo, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Plus, ShoppingCart, AlertTriangle, Edit, Search, Download } from 'lucide-react';
import api from '../lib/api';
import { formatCurrency, formatDate } from '../utils/format';
import useDebounce from '../hooks/useDebounce';
import PageHeader from '../components/ui/PageHeader';
import Button from '../components/ui/Button';
import Badge from '../components/ui/Badge';
import Input from '../components/ui/Input';
import Select from '../components/ui/Select';
import EmptyState from '../components/ui/EmptyState';
import ResponsiveList from '../components/ui/ResponsiveList';
import Pagination from '../components/ui/Pagination';
import Card, { CardBody } from '../components/ui/Card';
import { isWebView, safePdfName, savePdf } from '../utils/pdfDownload';
import logoUrl from '../assets/logo.png';

const loadLogoBase64 = async (url) => {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const blob = await res.blob();
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(reader.result);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
};

export default function Purchases() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const page = parseInt(searchParams.get('page') || '1', 10);
  const [searchInput, setSearchInput] = useState('');
  const debouncedSearch = useDebounce(searchInput, 300);
  const [statusFilter, setStatusFilter] = useState('active');
  const [sortBy, setSortBy] = useState('date');
  const [sortOrder, setSortOrder] = useState('desc');
  const [downloadingPDF, setDownloadingPDF] = useState(false);

  const { data: settingsResponse } = useQuery({
    queryKey: ['settings'],
    queryFn: async () => {
      const res = await api.get('/settings');
      return res.data?.data;
    },
  });

  const settings = settingsResponse || {
    businessName: 'Sibham Enterprises',
    gstin: '19DSCPK9203C1ZX',
    address: 'Government Contractor & General Supplier',
    phone: '',
    state: 'West Bengal',
  };

  // Reset to page 1 on search change
  useEffect(() => {
    if (debouncedSearch && page !== 1) {
      setSearchParams({ page: '1' });
    }
  }, [debouncedSearch]);

  // Query purchases with pagination, search, status and sorting
  const {
    data: purchasesResponse,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ['purchases', page, debouncedSearch, statusFilter, sortBy, sortOrder],
    queryFn: async () => {
      const res = await api.get('/purchases', {
        params: {
          page,
          limit: 20,
          search: debouncedSearch,
          status: statusFilter,
          sortBy,
          sortOrder,
        },
      });
      return res.data || {};
    },
  });

  const purchases = purchasesResponse?.data || [];
  const pagination = purchasesResponse?.pagination || { total: 0, totalPages: 1 };

  const handlePageChange = (newPage) => {
    setSearchParams({ page: String(newPage) });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleDownloadPurchasePDF = async () => {
    setDownloadingPDF(true);
    try {
      let allPurchases = [];
      let currentPage = 1;
      let totalPages = 1;

      try {
        do {
          const res = await api.get('/purchases', {
            params: {
              page: currentPage,
              limit: 100,
              search: debouncedSearch,
              status: statusFilter,
              sortBy,
              sortOrder,
            },
          });
          const chunk = res.data?.data || [];
          allPurchases = allPurchases.concat(chunk);
          totalPages = res.data?.pagination?.totalPages || 1;
          currentPage += 1;
        } while (currentPage <= totalPages);
      } catch {
        allPurchases = purchases;
      }

      if (!allPurchases || allPurchases.length === 0) {
        alert('No purchases available to export.');
        return;
      }

      const [{ jsPDF }, { default: autoTable }] = await Promise.all([
        import('jspdf'),
        import('jspdf-autotable'),
      ]);

      const doc = new jsPDF({
        orientation: 'portrait',
        unit: 'mm',
        format: 'a4',
      });

      const primaryColor = [194, 65, 12]; // #C2410C
      const darkColor = [15, 23, 42];     // #0F172A
      const mutedColor = [100, 116, 139]; // #64748B
      const dangerColor = [185, 28, 28];  // #B91C1C
      const successColor = [21, 128, 61]; // #15803D

      const formatRs = (val) =>
        `Rs. ${new Intl.NumberFormat('en-IN', {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        }).format(Number(val) || 0)}`;

      // 1. Business Header & Brand Logo
      let logoData = null;
      try {
        logoData = await loadLogoBase64(logoUrl);
      } catch {
        // Fallback without logo
      }

      const hasLogo = !!logoData;
      const logoW = 15.5;
      const logoH = 13;
      const logoX = 14;
      const logoY = 13.5;
      const textX = hasLogo ? logoX + logoW + 3.5 : 14;

      if (hasLogo) {
        try {
          doc.addImage(logoData, 'PNG', logoX, logoY, logoW, logoH);
        } catch {
          // ignore if addImage fails
        }
      }

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(14);
      doc.setTextColor(...darkColor);
      doc.text(settings.businessName || 'Sibham Enterprises', textX, 17.5);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(...mutedColor);
      let y = 21.5;
      if (settings.address) {
        doc.text(settings.address, textX, y, { maxWidth: 85 });
        y += 4;
      }
      const contactInfo = [
        settings.phone ? `Phone: ${settings.phone}` : '',
        settings.gstin ? `GSTIN: ${settings.gstin}` : '',
        settings.state ? `State: ${settings.state}` : '',
      ]
        .filter(Boolean)
        .join('  |  ');
      if (contactInfo) {
        doc.text(contactInfo, textX, y, { maxWidth: 85 });
        y += 4.5;
      }

      // 2. Report Title (Right Header)
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(13);
      doc.setTextColor(...primaryColor);
      doc.text('PURCHASE HISTORY REPORT', 196, 17.5, { align: 'right' });

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(...mutedColor);
      doc.text(`Generated: ${formatDate(new Date())}`, 196, 23, { align: 'right' });

      const filterText = [
        `Status: ${statusFilter.toUpperCase()}`,
        debouncedSearch ? `Search: "${debouncedSearch}"` : '',
      ]
        .filter(Boolean)
        .join('  |  ');
      doc.text(filterText, 196, 27.5, { align: 'right' });

      // Divider line
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.5);
      const dividerY = Math.max(y + 2, hasLogo ? logoY + logoH + 4 : 28, 31);
      doc.line(14, dividerY, 196, dividerY);

      // 3. Summary Totals Box
      const calcRows =
        statusFilter === 'cancelled'
          ? allPurchases
          : allPurchases.filter((p) => p.status !== 'cancelled');

      let totalAmount = 0;
      let totalPaid = 0;
      let totalDue = 0;
      calcRows.forEach((p) => {
        totalAmount += Number(p.grandTotal) || 0;
        totalPaid += Number(p.paidAmount) || 0;
        totalDue += Number(p.dueAmount) || 0;
      });

      const summaryY = dividerY + 4;
      doc.setFillColor(248, 250, 252);
      doc.roundedRect(14, summaryY, 182, 16, 2, 2, 'F');

      // Col 1: Total Count
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(...mutedColor);
      doc.text('Total Bills', 18, summaryY + 5.5);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.setTextColor(...darkColor);
      doc.text(String(allPurchases.length), 18, summaryY + 11.5);

      // Col 2: Total Amount
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(...mutedColor);
      doc.text('Total Purchase Amount', 52, summaryY + 5.5);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10.5);
      doc.setTextColor(...darkColor);
      doc.text(formatRs(totalAmount), 52, summaryY + 11.5);

      // Col 3: Total Paid
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(...mutedColor);
      doc.text('Total Paid', 110, summaryY + 5.5);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10.5);
      doc.setTextColor(...successColor);
      doc.text(formatRs(totalPaid), 110, summaryY + 11.5);

      // Col 4: Total Due
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(...mutedColor);
      doc.text('Total Due', 192, summaryY + 5.5, { align: 'right' });
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10.5);
      doc.setTextColor(...(totalDue > 0 ? dangerColor : mutedColor));
      doc.text(formatRs(totalDue), 192, summaryY + 11.5, { align: 'right' });

      // 4. Purchases Table
      const headColumns = ['#', 'Purchase No', 'Date', 'Supplier', 'Total', 'Paid', 'Due', 'Status'];
      const rowMeta = [];
      const tableRows = allPurchases.map((p, idx) => {
        const isCancelled = p.status === 'cancelled';
        const isArchived = p.status === 'archived';
        const statusLabel = isCancelled ? 'CANCELLED' : isArchived ? 'ARCHIVED' : 'ACTIVE';
        const hasDue = (Number(p.dueAmount) || 0) > 0 && !isCancelled;

        rowMeta.push({ status: p.status, hasDue });

        return [
          idx + 1,
          p.purchaseNo || '—',
          formatDate(p.date),
          p.supplier?.name || '—',
          formatRs(p.grandTotal),
          formatRs(p.paidAmount),
          formatRs(p.dueAmount),
          statusLabel,
        ];
      });

      autoTable(doc, {
        startY: summaryY + 20,
        head: [headColumns],
        body: tableRows,
        theme: 'striped',
        headStyles: {
          fillColor: darkColor,
          textColor: [255, 255, 255],
          fontStyle: 'bold',
          fontSize: 8,
          halign: 'left',
        },
        columnStyles: {
          0: { cellWidth: 8, halign: 'center' },
          1: { cellWidth: 26, fontStyle: 'bold' },
          2: { cellWidth: 22 },
          3: { cellWidth: 'auto' },
          4: { cellWidth: 25, halign: 'right' },
          5: { cellWidth: 25, halign: 'right' },
          6: { cellWidth: 25, halign: 'right', fontStyle: 'bold' },
          7: { cellWidth: 20, halign: 'right', fontSize: 7, fontStyle: 'bold' },
        },
        styles: {
          fontSize: 8,
          cellPadding: 2.5,
          textColor: darkColor,
        },
        didParseCell: (data) => {
          if (data.section === 'head' && [4, 5, 6, 7].includes(data.column.index)) {
            data.cell.styles.halign = 'right';
          }
          if (data.section === 'body') {
            const meta = rowMeta[data.row.index];
            if (data.column.index === 6 && meta?.hasDue) {
              data.cell.styles.textColor = dangerColor;
            }
            if (data.column.index === 7) {
              if (meta?.status === 'cancelled') data.cell.styles.textColor = dangerColor;
              else if (meta?.status === 'archived') data.cell.styles.textColor = [180, 83, 9];
              else data.cell.styles.textColor = successColor;
            }
          }
        },
        margin: { left: 14, right: 14 },
      });

      const safeDate = new Date().toISOString().split('T')[0];
      const filename = safePdfName(`Purchase-History-${statusFilter}-${safeDate}.pdf`);
      await savePdf(doc, filename);
    } catch (err) {
      console.error('Purchase history PDF export error:', err);
      if (isWebView()) {
        alert('Could not prepare the file. Please try again.');
      } else {
        alert('Could not generate the PDF file. Please try again.');
      }
    } finally {
      setDownloadingPDF(false);
    }
  };

  const columns = useMemo(
    () => [
      {
        header: 'Purchase No',
        accessor: (p) => <span className="font-semibold text-text">{p.purchaseNo}</span>,
      },
      {
        header: 'Date',
        accessor: (p) => <span className="text-muted">{formatDate(p.date)}</span>,
      },
      {
        header: 'Supplier',
        accessor: (p) => <span className="font-medium text-text">{p.supplier?.name || '—'}</span>,
      },
      {
        header: 'Total',
        align: 'right',
        isNumeric: true,
        accessor: (p) => <span className="font-medium text-text">{formatCurrency(p.grandTotal)}</span>,
      },
      {
        header: 'Paid',
        align: 'right',
        isNumeric: true,
        accessor: (p) => <span className="text-muted">{formatCurrency(p.paidAmount)}</span>,
      },
      {
        header: 'Due',
        align: 'right',
        isNumeric: true,
        accessor: (p) => (
          <span
            className={`font-semibold ${
              p.dueAmount > 0 && p.status !== 'cancelled' ? 'text-danger' : 'text-text'
            }`}
          >
            {formatCurrency(p.dueAmount)}
          </span>
        ),
      },
      {
        header: 'Status',
        accessor: (p) => (
          <Badge
            variant={p.status === 'cancelled' ? 'danger' : p.status === 'archived' ? 'warning' : 'success'}
            size="sm"
          >
            {p.status === 'cancelled' ? 'Cancelled' : p.status === 'archived' ? 'Archived' : 'Active'}
          </Badge>
        ),
      },
      {
        header: 'Actions',
        align: 'right',
        accessor: (p) =>
          p.status !== 'cancelled' ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={(e) => {
                e.stopPropagation();
                navigate(`/purchases/${p._id}/edit`);
              }}
              className="p-1 min-h-[32px] text-muted hover:text-text"
              title="Edit Purchase"
            >
              <Edit className="h-4 w-4" />
            </Button>
          ) : null,
      },
    ],
    [navigate]
  );

  const renderMobileCard = (purchase) => {
    const isCancelled = purchase.status === 'cancelled';
    const isArchived = purchase.status === 'archived';

    return (
      <Card className="hover:border-primary/50 transition-colors shadow-xs">
        <CardBody className="p-3.5 space-y-2.5">
          <div className="flex items-start justify-between gap-2">
            <div>
              <span className="font-bold text-sm text-text block">{purchase.purchaseNo}</span>
              <span className="text-xs text-muted">{formatDate(purchase.date)}</span>
            </div>
            <div className="flex items-center gap-1.5">
              <Badge
                variant={isCancelled ? 'danger' : isArchived ? 'warning' : 'success'}
                size="sm"
              >
                {isCancelled ? 'Cancelled' : isArchived ? 'Archived' : 'Active'}
              </Badge>
              {!isCancelled && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={(e) => {
                    e.stopPropagation();
                    navigate(`/purchases/${purchase._id}/edit`);
                  }}
                  className="p-1 min-h-[28px] text-muted hover:text-text"
                  title="Edit Purchase"
                >
                  <Edit className="h-3.5 w-3.5" />
                </Button>
              )}
            </div>
          </div>

          <div className="text-xs font-medium text-text">
            Supplier: <span className="font-semibold">{purchase.supplier?.name || '—'}</span>
          </div>

          <div className="flex items-center justify-between text-xs pt-2 border-t border-slate-100 tabular-nums">
            <div>
              <span className="text-muted block text-[11px]">Total</span>
              <span className="font-semibold text-text">{formatCurrency(purchase.grandTotal)}</span>
            </div>
            <div className="text-center">
              <span className="text-muted block text-[11px]">Paid</span>
              <span className="text-muted font-medium">{formatCurrency(purchase.paidAmount)}</span>
            </div>
            <div className="text-right">
              <span className="text-muted block text-[11px]">Due</span>
              <span
                className={`font-bold ${
                  purchase.dueAmount > 0 && !isCancelled ? 'text-danger' : 'text-text'
                }`}
              >
                {formatCurrency(purchase.dueAmount)}
              </span>
            </div>
          </div>
        </CardBody>
      </Card>
    );
  };

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Header */}
      <PageHeader
        title="Purchases"
        description="View past vendor bills, inward stock entries, and supplier liabilities."
        actions={
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full sm:w-auto">
            <Button
              variant="secondary"
              onClick={handleDownloadPurchasePDF}
              disabled={downloadingPDF || purchases.length === 0}
              loading={downloadingPDF}
              className="gap-2 w-full sm:w-auto min-h-[44px]"
              title="Download Purchase History PDF"
            >
              <Download className="h-4 w-4" />
              <span>Export PDF</span>
            </Button>
            <Button
              variant="primary"
              onClick={() => navigate('/purchases/new')}
              className="gap-2 w-full sm:w-auto min-h-[44px]"
            >
              <Plus className="h-4 w-4" />
              <span>New Purchase</span>
            </Button>
          </div>
        }
      />

      {/* Filter and Sorting Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 w-full sm:w-auto flex-1 flex-wrap">
          {/* Search Box */}
          <div className="w-full sm:max-w-xs">
            <Input
              placeholder="Search by purchase no, invoice ref, or supplier..."
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              rightElement={<Search className="h-4 w-4 text-muted" />}
              className="w-full"
            />
          </div>

          {/* Status Filter */}
          <div className="w-full sm:w-44">
            <Select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setSearchParams({ page: '1' });
              }}
              placeholder={null}
              className="text-xs"
            >
              <option value="active">Active Purchases</option>
              <option value="archived">Archived Purchases</option>
              <option value="cancelled">Cancelled Purchases</option>
              <option value="all">All Purchases</option>
            </Select>
          </div>

          {/* Sort By */}
          <div className="w-full sm:w-52">
            <Select
              value={`${sortBy}:${sortOrder}`}
              onChange={(e) => {
                const [sb, so] = e.target.value.split(':');
                setSortBy(sb);
                setSortOrder(so);
                setSearchParams({ page: '1' });
              }}
              placeholder={null}
              className="text-xs"
            >
              <option value="date:desc">Date: Newest First</option>
              <option value="date:asc">Date: Oldest First</option>
              <option value="grandTotal:desc">Grand Total: High to Low</option>
              <option value="grandTotal:asc">Grand Total: Low to High</option>
              <option value="dueAmount:desc">Balance Due: High to Low</option>
              <option value="purchaseNo:desc">Purchase No: Z to A</option>
              <option value="purchaseNo:asc">Purchase No: A to Z</option>
            </Select>
          </div>
        </div>
      </div>

      {/* Content States */}
      {isError ? (
        <div className="flex flex-col items-center justify-center rounded-lg border border-red-200 bg-red-50 p-8 sm:p-12 text-center shadow-xs">
          <AlertTriangle className="h-8 w-8 text-danger mb-2" />
          <h3 className="text-base font-semibold text-danger">Failed to load purchases</h3>
          <p className="mt-1 text-xs sm:text-sm text-slate-600">
            {error?.response?.data?.message || error?.message || 'An error occurred'}
          </p>
          <Button variant="secondary" size="sm" onClick={() => refetch()} className="mt-4 min-h-[44px]">
            Try Again
          </Button>
        </div>
      ) : purchases.length === 0 && !isLoading ? (
        <EmptyState
          icon={ShoppingCart}
          title="No purchases recorded yet"
          description="Create your first purchase entry to add inventory and update supplier accounts."
          actionLabel="New Purchase"
          onAction={() => navigate('/purchases/new')}
        />
      ) : (
        <>
          <ResponsiveList
            data={purchases}
            columns={columns}
            loading={isLoading}
            renderMobileCard={renderMobileCard}
            onRowClick={(p) => navigate(`/purchases/${p._id}`)}
          />

          <Pagination
            currentPage={pagination.page || page}
            totalPages={pagination.totalPages || 1}
            total={pagination.total || 0}
            limit={pagination.limit || 20}
            onPageChange={handlePageChange}
          />
        </>
      )}
    </div>
  );
}
