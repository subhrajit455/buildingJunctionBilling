import React, { useRef, useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Download,
  Printer,
  Trash2,
  AlertCircle,
  CheckCircle2,
  Clock,
  Phone,
  MapPin,
  FileText,
  Calendar,
  CreditCard,
  ShieldCheck,
  Edit,
  Eye,
  Paperclip,
} from 'lucide-react';
import html2canvas from 'html2canvas-pro';
import api from '../lib/api';
import { formatCurrency, formatDate, numberToWords } from '../utils/format';
import { isWebView, safePdfName, savePdf } from '../utils/pdfDownload';
import Button from '../components/ui/Button';
import Badge from '../components/ui/Badge';
import Spinner from '../components/ui/Spinner';
import Modal from '../components/ui/Modal';
import BillAttachmentUploader from '../components/bills/BillAttachmentUploader';
import BillAttachmentModal from '../components/bills/BillAttachmentModal';
import { brandLogoUrl as logoUrl, getThemeColor } from '../utils/pdfBranding';

export default function InvoiceDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const printRef = useRef(null);
  const [downloadingPDF, setDownloadingPDF] = useState(false);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [isViewAttachmentOpen, setIsViewAttachmentOpen] = useState(false);

  // Attach bill mutation (upload later)
  const attachBillMutation = useMutation({
    mutationFn: async (attachmentData) => {
      const res = await api.post(`/sales/${id}/attachment`, attachmentData);
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['sale', id] });
      queryClient.invalidateQueries({ queryKey: ['sales'] });
    },
  });

  // Remove bill attachment mutation
  const removeBillMutation = useMutation({
    mutationFn: async () => {
      const res = await api.delete(`/sales/${id}/attachment`);
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['sale', id] });
      queryClient.invalidateQueries({ queryKey: ['sales'] });
    },
  });

  // Fetch sale invoice
  const {
    data: saleResponse,
    isLoading: saleLoading,
    isError: saleError,
  } = useQuery({
    queryKey: ['sale', id],
    queryFn: async () => {
      const res = await api.get(`/sales/${id}`);
      return res.data?.data;
    },
    enabled: !!id,
  });

  // Fetch settings for business header
  const { data: settingsResponse } = useQuery({
    queryKey: ['settings'],
    queryFn: async () => {
      const res = await api.get('/settings');
      return res.data?.data;
    },
  });

  const sale = saleResponse;
  const settings = settingsResponse || {
    businessName: 'Building Junction',
    gstin: '',
    address: '',
    phone: '',
    state: 'West Bengal',
  };

  const deleteMutation = useMutation({
    mutationFn: async () => {
      const res = await api.delete(`/sales/${id}`);
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['sales'] });
      queryClient.invalidateQueries({ queryKey: ['products'] });
      queryClient.invalidateQueries({ queryKey: ['inventory'] });
      queryClient.invalidateQueries({ queryKey: ['customers'] });
      queryClient.invalidateQueries({ queryKey: ['customer-ledger'] });
      navigate('/billing');
    },
    onError: (err) => {
      setDeleteError(
        err.response?.data?.message || err.message || 'Failed to delete invoice'
      );
    },
  });

  const [logoSrc, setLogoSrc] = useState(logoUrl);

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch(logoUrl);
        const blob = await res.blob();
        const reader = new FileReader();
        reader.onloadend = () => setLogoSrc(reader.result);
        reader.readAsDataURL(blob);
      } catch {
        /* keep original logoUrl */
      }
    })();
  }, []);

  const buildPdfDoc = async () => {
    if (!sale || !printRef.current) return null;
    await document.fonts?.ready;
    await new Promise((resolve) => setTimeout(resolve, 60));

    const [canvas, { jsPDF }] = await Promise.all([
      html2canvas(printRef.current, {
        scale: 2,
        useCORS: true,
        logging: false,
        backgroundColor: getThemeColor('--card'),
        windowWidth: 794,
        onclone: (doc, el) => {
          const style = doc.createElement('style');
          style.textContent = `
            * {
              letter-spacing: normal !important;
              font-variant-numeric: normal !important;
            }
            img { display: block !important; }
            svg { display: inline-block !important; vertical-align: middle !important; }
            .inline-flex, .flex { line-height: 1.25; }
          `;
          doc.head.appendChild(style);

          if (el.parentElement) el.parentElement.style.overflow = 'visible';
          Object.assign(el.style, {
            width: '794px',
            minWidth: '794px',
            maxWidth: '794px',
            margin: '0',
            padding: '32px',
            boxSizing: 'border-box',
            borderRadius: '0',
            border: 'none',
            boxShadow: 'none',
          });
        },
      }),
      import('jspdf'),
    ]);

    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
    const margin = 8;
    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();
    const printW = pageW - margin * 2;
    const printH = pageH - margin * 2;

    const pxPerMm = canvas.width / printW;
    const pageHpx = Math.floor(printH * pxPerMm);
    let y = 0,
      page = 0;

    while (y < canvas.height) {
      const sliceH = Math.min(pageHpx, canvas.height - y);
      const slice = document.createElement('canvas');
      slice.width = canvas.width;
      slice.height = sliceH;
      const ctx = slice.getContext('2d');
      ctx.fillStyle = getThemeColor('--card');
      ctx.fillRect(0, 0, slice.width, slice.height);
      ctx.drawImage(canvas, 0, y, canvas.width, sliceH, 0, 0, canvas.width, sliceH);

      if (page > 0) doc.addPage();
      doc.addImage(
        slice.toDataURL('image/jpeg', 0.82),
        'JPEG',
        margin,
        margin,
        printW,
        sliceH / pxPerMm
      );
      y += sliceH;
      page++;
    }

    return doc;
  };

  const handleDownloadPDF = async () => {
    if (!sale || !printRef.current) return;
    try {
      setDownloadingPDF(true);
      const doc = await buildPdfDoc();
      if (!doc) return;

      const rawFileName = `${sale.invoiceNo || 'Tax-Invoice'}.pdf`;
      await savePdf(doc, rawFileName);
    } catch (err) {
      console.error('PDF generation error:', err);
      if (isWebView()) alert('Could not prepare the file. Please try again.');
      else window.print();
    } finally {
      setDownloadingPDF(false);
    }
  };

  const handlePrint = () => {
    window.print();
  };

  if (saleLoading) {
    return (
      <div className="flex h-96 items-center justify-center">
        <Spinner size="lg" />
      </div>
    );
  }

  if (saleError || !sale) {
    return (
      <div className="p-8 text-center space-y-3">
        <AlertCircle className="mx-auto h-8 w-8 text-danger" />
        <p className="text-base font-semibold text-text">Invoice not found</p>
        <Button variant="secondary" onClick={() => navigate('/billing')}>
          Back to Billing
        </Button>
      </div>
    );
  }

  const isInterState = sale.igst > 0;
  const isPaid = (sale.dueAmount || 0) <= 0;
  const isPartial = (sale.paidAmount || 0) > 0 && (sale.dueAmount || 0) > 0;
  const isStockSale = (sale.stockMode || 'STOCK') === 'STOCK';

  return (
    <div className="space-y-6 max-w-4xl mx-auto pb-16">
      {/* Action Bar (hidden on print) */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 print:hidden">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => navigate('/billing')}
          className="gap-2 text-muted hover:text-text self-start min-h-[44px]"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Back to Invoices</span>
        </Button>

        <div className="flex flex-wrap items-center gap-2 sm:gap-3 w-full sm:w-auto [&>button]:flex-1 [&>button]:sm:flex-none">
          {sale.isHistorical && sale.billAttachment?.fileUrl && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setIsViewAttachmentOpen(true)}
              className="gap-2 shadow-sm min-h-[44px] text-primary hover:text-primary-hover border-primary/30"
              title="View original past bill image/document"
            >
              <Paperclip className="h-4 w-4 text-primary" />
              <span>Original Bill</span>
            </Button>
          )}

          {!isWebView() && (
            <Button
              variant="secondary"
              size="sm"
              onClick={handlePrint}
              className="gap-2 shadow-sm min-h-[44px]"
            >
              <Printer className="h-4 w-4" />
              <span>Print Invoice</span>
            </Button>
          )}
          <Button
            variant="secondary"
            size="sm"
            onClick={() => navigate(`/billing/${id}/edit`)}
            className="gap-2 shadow-sm min-h-[44px]"
          >
            <Edit className="h-4 w-4" />
            <span>Edit Invoice</span>
          </Button>

          <Button
            variant="primary"
            size="sm"
            onClick={handleDownloadPDF}
            loading={downloadingPDF}
            disabled={downloadingPDF}
            className="gap-2 shadow-sm min-h-[44px]"
          >
            <Download className="h-4 w-4" />
            <span>{downloadingPDF ? 'Generating...' : 'Download PDF'}</span>
          </Button>
          <Button
            variant="danger"
            size="sm"
            onClick={() => {
              setDeleteError('');
              setIsDeleteModalOpen(true);
            }}
            className="gap-2 shadow-sm min-h-[44px]"
          >
            <Trash2 className="h-4 w-4" />
            <span>Delete Invoice</span>
          </Button>
        </div>
      </div>

      {/* Invoice Document Canvas: horizontal scroll container on mobile so document is never squashed */}
      <div className="overflow-x-auto -mx-4 sm:mx-0 px-4 sm:px-0 py-1 print:overflow-visible print:mx-0 print:px-0">
        <div
          ref={printRef}
          id="invoice-print"
          className="min-w-[760px] rounded-xl border border-border bg-card p-6 sm:p-10 shadow-md space-y-7 print:border-none print:shadow-none print:p-0 print:m-0 print:min-w-0 print:w-full print:space-y-6"
        >
        {/* Top Header: Brand Logo + Business Info + Tax Invoice Badge */}
        <div className="flex items-start justify-between gap-6 border-b border-border pb-6">
          <div className="flex items-start gap-4">
            {/* Logo */}
            <div className="flex h-20 w-16 items-center justify-center rounded-xl bg-card p-0.5 border border-border/80 shadow-sm flex-shrink-0">
              <img
                src={logoSrc || logoUrl}
                alt="Building Junction logo"
                className="block h-full w-full object-contain"
              />
            </div>
            <div>
              <h1 className="text-2xl font-black tracking-tight text-text uppercase">
                {settings.businessName || 'Building Junction'}
              </h1>
              <p className="text-xs font-medium text-muted mt-0.5">
                Products, services, and business supplies
              </p>
              {settings.address && (
                <div className="flex items-center gap-1.5 text-xs text-muted mt-1">
                  <MapPin className="h-3.5 w-3.5 flex-shrink-0 text-muted" />
                  <span>{settings.address}</span>
                </div>
              )}
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted mt-1.5">
                {settings.phone && (
                  <span className="flex items-center gap-1">
                    <Phone className="h-3 w-3 text-muted" />
                    <strong>{settings.phone}</strong>
                  </span>
                )}
                {settings.gstin && (
                  <span>
                    GSTIN: <strong className="font-mono text-text font-bold">{settings.gstin}</strong>
                  </span>
                )}
                {settings.state && <span>State: <strong>{settings.state}</strong></span>}
              </div>
            </div>
          </div>

          {/* Right Header: Tax Invoice Pill & Invoice Metadata */}
          <div className="text-right flex-shrink-0 flex flex-col items-end">
            <div className="flex items-center justify-end">
              <Badge variant={isStockSale ? 'success' : 'info'} size="sm" className="mr-2.5">
                {isStockSale ? 'Sale from stock' : 'Sale without stock'}
              </Badge>
              {sale.isHistorical && (
                <span className="inline-flex items-center justify-center rounded-md bg-warning-soft text-warning-foreground border border-warning/30 px-2.5 py-1 text-xs font-bold uppercase mr-2.5 flex-shrink-0 whitespace-nowrap leading-none">
                  Past Record
                </span>
              )}
              <div className="inline-flex items-center justify-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs font-bold uppercase text-on-primary shadow-sm flex-shrink-0 whitespace-nowrap leading-none">
                <FileText className="h-3.5 w-3.5 text-primary flex-shrink-0" />
                <span className="leading-none">TAX INVOICE</span>
              </div>
            </div>
            <p className="text-xl font-extrabold text-primary mt-2 font-mono tracking-tight text-right">
              {sale.invoiceNo}
            </p>
            <div className="flex justify-end items-center gap-1.5 text-xs text-muted mt-1">
              <Calendar className="h-3.5 w-3.5 text-muted" />
              <span>Date: <strong>{formatDate(sale.date)}</strong></span>
            </div>
            <div className="mt-2 flex justify-end">
              {isPaid ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-primary-light text-primary border border-primary/30 px-3 py-1 text-xs font-bold shadow-sm leading-none">
                  <CheckCircle2 className="h-3.5 w-3.5 flex-shrink-0" />
                  <span className="leading-none">PAID</span>
                </span>
              ) : isPartial ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-warning-soft text-warning-foreground border border-warning/30 px-3 py-1 text-xs font-bold shadow-sm leading-none">
                  <Clock className="h-3.5 w-3.5 flex-shrink-0" />
                  <span className="leading-none">PARTIALLY PAID</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-danger-soft text-danger-foreground border border-danger/30 px-3 py-1 text-xs font-bold shadow-sm leading-none">
                  <AlertCircle className="h-3.5 w-3.5 flex-shrink-0" />
                  <span className="leading-none">UNPAID</span>
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Bill To & Dispatch Details Box */}
        <div className="grid grid-cols-2 gap-4 rounded-xl bg-surface/80 p-4 border border-border">
          {/* Bill To Customer */}
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-muted mb-1.5 flex items-center gap-1">
              <span>Billed To (Customer Details)</span>
            </p>
            <p className="text-base font-bold text-text">
              {sale.customerSnapshot?.name || 'Walk-in / Cash Customer'}
            </p>
            {sale.customerSnapshot?.address && (
              <p className="text-xs text-muted mt-0.5">{sale.customerSnapshot.address}</p>
            )}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted mt-2">
              {sale.customerSnapshot?.phone && (
                <span>
                  Phone: <strong>{sale.customerSnapshot.phone}</strong>
                </span>
              )}
              {sale.customerSnapshot?.gstin && (
                <span>
                  GSTIN:{' '}
                  <strong className="font-mono text-text font-bold">
                    {sale.customerSnapshot.gstin}
                  </strong>
                </span>
              )}
            </div>
          </div>

          {/* Supply & Meta */}
          <div className="border-l border-border/80 pl-4 space-y-1.5 text-xs text-muted">
            <p className="text-[11px] font-bold uppercase tracking-wider text-muted mb-1.5">
              Invoice &amp; Supply Details
            </p>
            <div className="flex justify-between">
              <span>Place of Supply:</span>
              <strong className="text-text">
                {sale.customerSnapshot?.state || settings.state || 'Local State'}
              </strong>
            </div>
            <div className="flex justify-between">
              <span>GST Category:</span>
              <strong className="text-text">
                {isInterState ? 'Inter-State (IGST)' : 'Intra-State (CGST + SGST)'}
              </strong>
            </div>
            <div className="flex justify-between">
              <span>Settlement Mode:</span>
              <strong className="text-text flex items-center gap-1">
                <CreditCard className="h-3 w-3 text-muted" />
                <span>{sale.paymentMode || 'Cash'}</span>
              </strong>
            </div>
          </div>
        </div>

        {/* Line Items Table */}
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full text-left text-sm border-collapse">
            <thead>
              <tr className="bg-primary-light text-text text-xs font-semibold uppercase tracking-wider">
                <th className="py-3 px-3 w-10 text-center">#</th>
                <th className="py-3 px-3">Item Description</th>
                <th className="py-3 px-3 text-center">HSN</th>
                <th className="py-3 px-3 text-right">Qty</th>
                <th className="py-3 px-3 text-center">Unit</th>
                <th className="py-3 px-3 text-right">Rate (₹)</th>
                <th className="py-3 px-3 text-right">Taxable Val (₹)</th>
                <th className="py-3 px-3 text-right">GST %</th>
                <th className="py-3 px-3 text-right">Total Amount (₹)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border bg-card">
              {(sale.items || []).map((it, idx) => (
                <tr
                  key={idx}
                  className={idx % 2 === 0 ? 'bg-card' : 'bg-surface/50 hover:bg-surface/50'}
                >
                  <td className="py-3 px-3 text-xs text-muted text-center">{idx + 1}</td>
                  <td className="py-3 px-3 font-semibold text-text">{it.productName}</td>
                  <td className="py-3 px-3 text-center text-xs text-muted font-mono">
                    {it.hsn || '—'}
                  </td>
                  <td className="py-3 px-3 text-right font-bold tabular-nums text-text">
                    {it.quantity}
                  </td>
                  <td className="py-3 px-3 text-center text-xs text-muted font-medium">
                    {it.unit}
                  </td>
                  <td className="py-3 px-3 text-right tabular-nums text-muted">
                    {formatCurrency(it.rate)}
                  </td>
                  <td className="py-3 px-3 text-right tabular-nums font-medium text-text">
                    {formatCurrency(it.taxableAmount)}
                  </td>
                  <td className="py-3 px-3 text-right tabular-nums text-xs font-semibold text-text">
                    {it.gstRate}%
                  </td>
                  <td className="py-3 px-3 text-right font-bold tabular-nums text-text">
                    {formatCurrency(it.amount)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Summary Footer */}
        <div className="grid grid-cols-2 gap-6 pt-2 border-t border-border avoid-break">
          {/* Left Column: Words, Terms, Notes */}
          <div className="space-y-4">
            <div className="rounded-lg bg-surface p-3.5 border border-border">
              <p className="text-[11px] font-bold uppercase tracking-wider text-muted">
                Invoice Total (in words):
              </p>
              <p className="text-sm font-bold text-text mt-1 italic">
                {numberToWords(sale.grandTotal)}
              </p>
            </div>

            {sale.notes && (
              <div className="rounded-lg bg-surface p-3 text-xs text-muted border border-border">
                <span className="font-bold text-text block mb-1">Invoice Notes:</span>
                {sale.notes}
              </div>
            )}

            <div className="rounded-lg border border-border bg-surface/60 p-3 text-[11px] text-muted space-y-1 avoid-break">
              <div className="flex items-center gap-1 font-semibold text-text">
                <ShieldCheck className="h-3.5 w-3.5 text-primary" />
                <span>Terms &amp; Conditions</span>
              </div>
              <p>• Goods once sold and dispatched will not be returned or exchanged.</p>
              <p>• All claims or weight discrepancies must be reported upon delivery.</p>
              <p>• Subject to local district jurisdiction only.</p>
            </div>
          </div>

          {/* Right Column: Tax Breakdown & Final Figures */}
          <div className="space-y-2.5 text-sm">
            <div className="flex justify-between text-muted text-xs">
              <span>Taxable Value:</span>
              <span className="font-semibold text-text tabular-nums text-sm">
                {formatCurrency(sale.subtotal)}
              </span>
            </div>

            {isInterState ? (
              <div className="flex justify-between text-muted text-xs">
                <span>Integrated GST (IGST):</span>
                <span className="font-semibold text-text tabular-nums text-sm">
                  {formatCurrency(sale.igst)}
                </span>
              </div>
            ) : (
              <>
                <div className="flex justify-between text-muted text-xs">
                  <span>Central GST (CGST):</span>
                  <span className="font-semibold text-text tabular-nums text-sm">
                    {formatCurrency(sale.cgst)}
                  </span>
                </div>
                <div className="flex justify-between text-muted text-xs">
                  <span>State GST (SGST):</span>
                  <span className="font-semibold text-text tabular-nums text-sm">
                    {formatCurrency(sale.sgst)}
                  </span>
                </div>
              </>
            )}

            {/* Total GST */}
            <div className="flex justify-between text-xs text-muted border-t border-border pt-1.5">
              <span>Total Tax Amount:</span>
              <span className="font-semibold tabular-nums text-text">
                {formatCurrency(sale.igst || (sale.cgst + sale.sgst))}
              </span>
            </div>

            {/* Grand Total Highlight Box */}
            <div className="flex justify-between items-center rounded-lg bg-primary text-on-primary p-3.5 font-bold shadow-sm">
              <span className="text-sm uppercase tracking-wide">Grand Total:</span>
              <span className="text-xl tabular-nums text-primary font-black">
                {formatCurrency(sale.grandTotal)}
              </span>
            </div>

            {/* Paid & Due Breakdown */}
            <div className="rounded-lg bg-surface border border-border p-3 space-y-1.5 text-xs">
              <div className="flex justify-between text-primary">
                <span className="font-semibold">
                  Amount Paid ({sale.paymentMode || 'Cash'}):
                </span>
                <span className="font-bold tabular-nums text-sm">
                  {formatCurrency(sale.paidAmount)}
                </span>
              </div>
              <div className="flex justify-between border-t border-border/80 pt-1.5 font-bold">
                <span className="text-text">Balance Due:</span>
                <span
                  className={`tabular-nums text-sm ${
                    sale.dueAmount > 0 ? 'text-danger' : 'text-primary'
                  }`}
                >
                  {formatCurrency(sale.dueAmount)}
                  {sale.dueAmount <= 0 && (
                    <span className="ml-1 text-[11px] font-normal text-primary">
                      (Settled)
                    </span>
                  )}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Footer Signature Block */}
        <div className="pt-8 flex justify-between items-end border-t border-border avoid-break">
          <div className="text-[11px] text-muted italic">
            This is a computer generated invoice and does not require a physical seal if authorized digitally.
          </div>
          <div className="text-center w-64 border-t border-muted pt-2">
            <p className="text-xs font-bold text-text uppercase">
              For {settings.businessName || 'Building Junction'}
            </p>
            <p className="text-[11px] text-muted mt-1">Authorized Signatory</p>
          </div>
        </div>
      </div>
      </div>

      {/* Past Bill Attachment Card (Shown only for Historical / Past Bills) */}
      {sale.isHistorical && (
        <div className="print:hidden rounded-xl border border-border bg-card p-5 shadow-sm space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-border pb-3">
            <div className="flex items-center gap-2">
              <FileText className="h-4 w-4 text-primary" />
              <div>
                <h3 className="text-sm font-bold text-text">
                  Original Past Bill Document / Image
                </h3>
                <p className="text-xs text-muted">
                  Scanned receipt, physical bill photo, or PDF stored securely on VaisBucket.
                </p>
              </div>
            </div>
            <Badge variant="warning" size="sm" className="self-start sm:self-auto text-[10px] font-semibold">
              VaisBucket Cloud
            </Badge>
          </div>

          <BillAttachmentUploader
            attachment={sale.billAttachment?.fileUrl ? sale.billAttachment : null}
            onAttachmentChange={(newAttachment) => {
              if (newAttachment) {
                attachBillMutation.mutate(newAttachment);
              } else {
                removeBillMutation.mutate();
              }
            }}
            onViewAttachment={() => setIsViewAttachmentOpen(true)}
            disabled={attachBillMutation.isPending || removeBillMutation.isPending}
          />
        </div>
      )}

      {/* Bill Attachment Preview Modal */}
      <BillAttachmentModal
        isOpen={isViewAttachmentOpen}
        onClose={() => setIsViewAttachmentOpen(false)}
        attachment={sale.billAttachment}
        invoiceNo={sale.invoiceNo}
      />

      {/* Delete Confirmation Modal */}
      <Modal
        isOpen={isDeleteModalOpen}
        onClose={() => !deleteMutation.isPending && setIsDeleteModalOpen(false)}
        title="Delete Invoice"
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          <p className="text-sm text-text">
            Are you sure you want to delete invoice{' '}
            <span className="font-bold text-primary">{sale.invoiceNo}</span>?
          </p>
          <p className="text-xs text-muted">
            This will restore product stock, update the customer ledger, and permanently remove this invoice. This action cannot be undone.
          </p>

          {deleteError && (
            <div className="rounded-lg bg-danger-soft p-3 text-xs text-danger border border-danger/30">
              {deleteError}
            </div>
          )}

          <div className="flex justify-end gap-3 pt-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setIsDeleteModalOpen(false)}
              disabled={deleteMutation.isPending}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              size="sm"
              onClick={() => deleteMutation.mutate()}
              loading={deleteMutation.isPending}
              disabled={deleteMutation.isPending}
            >
              Confirm Delete
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
