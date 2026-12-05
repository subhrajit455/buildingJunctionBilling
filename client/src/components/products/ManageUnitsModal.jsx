import React, { useState, useEffect } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Plus,
  Trash2,
  AlertCircle,
  CheckCircle2,
} from 'lucide-react';
import api from '../../lib/api';
import Modal from '../ui/Modal';
import Input from '../ui/Input';
import Button from '../ui/Button';
import Badge from '../ui/Badge';

export default function ManageUnitsModal({
  isOpen,
  onClose,
  product,
  onSuccess,
}) {
  const queryClient = useQueryClient();

  // Working copy of units for this product
  // [{ name, factor, sellingPrice }]
  const [units, setUnits] = useState([]);
  const [newlyAddedUnit, setNewlyAddedUnit] = useState('');
  const [errorMessage, setErrorMessage] = useState('');

  const [newUnitName, setNewUnitName] = useState('');
  const [conversionFactor, setConversionFactor] = useState('1');
  const [newSellingPrice, setNewSellingPrice] = useState('');

  const baseUnit = product?.baseUnit?.toLowerCase() || '';

  useEffect(() => {
    if (product && product.units) {
      setUnits(
        product.units.map((u) => ({
          name: u.name,
          factor: Number(u.factor),
          sellingPrice: Number(u.sellingPrice) || 0,
        }))
      );
      setErrorMessage('');
      setNewlyAddedUnit('');
      resetAddForm();
    }
  }, [product, isOpen]);

  const resetAddForm = () => {
    setNewUnitName('');
    setConversionFactor('1');
    setNewSellingPrice('');
  };

  const effectiveNewUnitName = newUnitName.trim().toLowerCase();

  // Handle adding new unit row to staging
  const handleStageUnit = (e) => {
    e.preventDefault();
    setErrorMessage('');

    if (!effectiveNewUnitName) {
      setErrorMessage('Please choose or enter a unit name');
      return;
    }

    if (effectiveNewUnitName.length > 50) {
      setErrorMessage('Unit name cannot exceed 50 characters');
      return;
    }

    if (effectiveNewUnitName === baseUnit) {
      setErrorMessage(
        `"${effectiveNewUnitName}" is already the base unit for this product`
      );
      return;
    }

    const alreadyExists = units.some(
      (u) => u.name.toLowerCase() === effectiveNewUnitName
    );
    if (alreadyExists) {
      setErrorMessage(`Unit "${effectiveNewUnitName}" is already configured`);
      return;
    }

    const factorInput = conversionFactor.trim() ? Number(conversionFactor) : 1;
    if (!Number.isFinite(factorInput) || factorInput <= 0) {
      setErrorMessage('Conversion factor must be greater than 0');
      return;
    }

    const factor = Math.round(factorInput * 1e8) / 1e8;

    const price = newSellingPrice !== '' ? Number(newSellingPrice) : 0;
    if (!Number.isFinite(price) || price < 0) {
      setErrorMessage('Selling price must be a non-negative number');
      return;
    }

    const newEntry = {
      name: effectiveNewUnitName,
      factor,
      sellingPrice: price,
    };

    setUnits((prev) => [...prev, newEntry]);
    setNewlyAddedUnit(effectiveNewUnitName);
    resetAddForm();
  };

  // Handle removing a non-base unit
  const handleRemoveUnit = (unitName) => {
    if (unitName.toLowerCase() === baseUnit) {
      setErrorMessage('Cannot remove the base unit');
      return;
    }
    setUnits((prev) =>
      prev.filter((u) => u.name.toLowerCase() !== unitName.toLowerCase())
    );
  };

  // Handle editing selling price of an existing unit in the list
  const handlePriceEdit = (unitName, newPrice) => {
    setUnits((prev) =>
      prev.map((u) =>
        u.name.toLowerCase() === unitName.toLowerCase()
          ? { ...u, sellingPrice: Number(newPrice) || 0 }
          : u
      )
    );
  };

  // Mutation to save units via PATCH /api/products/:id/units
  const saveUnitsMutation = useMutation({
    mutationFn: async (payload) => {
      const res = await api.patch(`/products/${product._id}/units`, {
        units: payload,
      });
      return res.data?.data;
    },
    onSuccess: (updatedProduct) => {
      // Invalidate relevant queries
      queryClient.invalidateQueries({ queryKey: ['products'] });
      queryClient.invalidateQueries({ queryKey: ['products-search'] });
      queryClient.invalidateQueries({ queryKey: ['inventory'] });
      queryClient.invalidateQueries({ queryKey: ['quotations'] });
      queryClient.invalidateQueries({ queryKey: ['sales'] });

      if (onSuccess) {
        onSuccess(updatedProduct, newlyAddedUnit);
      }
      onClose();
    },
    onError: (err) => {
      setErrorMessage(
        err.response?.data?.message ||
          err.message ||
          'Failed to update product units'
      );
    },
  });

  const handleSave = () => {
    setErrorMessage('');
    // Ensure base unit is included with factor = 1
    const hasBase = units.some(
      (u) => u.name.toLowerCase() === baseUnit && Number(u.factor) === 1
    );
    if (!hasBase) {
      setErrorMessage(`Units must include the base unit "${baseUnit}" with factor 1.`);
      return;
    }

    saveUnitsMutation.mutate(units);
  };

  if (!isOpen || !product) return null;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`Manage Units — ${product.name}`}
      description={`Add custom unit names. Conversions are optional and default to 1 ${baseUnit}.`}
      maxWidth="max-w-xl"
    >
      <div className="space-y-5">
        {errorMessage && (
          <div className="p-3 rounded-lg bg-danger-soft border border-danger/30 text-danger text-xs flex items-start gap-2">
            <AlertCircle className="h-4 w-4 flex-shrink-0 mt-0.5" />
            <span>{errorMessage}</span>
          </div>
        )}

        {/* Existing Units List */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs font-semibold text-text uppercase tracking-wider">
            <span>Configured Units ({units.length})</span>
            <span className="text-[11px] text-muted normal-case font-normal">
              Base unit: <strong className="text-primary">{baseUnit}</strong>
            </span>
          </div>

          <div className="divide-y divide-border rounded-lg border border-border bg-surface/50 overflow-hidden">
            {units.map((u) => {
              const isBase = u.name.toLowerCase() === baseUnit;
              return (
                <div
                  key={u.name}
                  className="flex items-center justify-between p-3 text-xs bg-card"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-text capitalize">
                        {u.name}
                      </span>
                      {isBase ? (
                        <Badge variant="info" size="sm">
                          Base Unit (x1)
                        </Badge>
                      ) : (
                        <span className="text-muted text-[11px]">
                          1 {u.name} = {u.factor} {baseUnit}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-3">
                    {/* Selling price input */}
                    <div className="flex items-center gap-1.5">
                      <span className="text-muted text-[11px]">Sell Price: ₹</span>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        value={u.sellingPrice ?? ''}
                        onChange={(e) => handlePriceEdit(u.name, e.target.value)}
                        placeholder="0.00"
                        className="min-h-[44px] w-24 rounded border border-border bg-card px-2 py-1 text-[16px] text-left tabular-nums focus:border-primary focus:outline-none"
                      />
                    </div>

                    {/* Remove button */}
                    {!isBase ? (
                      <button
                        type="button"
                        onClick={() => handleRemoveUnit(u.name)}
                        className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded text-muted transition-colors hover:bg-danger-soft hover:text-danger"
                        title="Remove unit"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    ) : (
                      <div className="w-6" />
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Add Unit Section */}
        <form
          onSubmit={handleStageUnit}
          className="rounded-xl border border-dashed border-border bg-surface/70 p-4 space-y-3"
        >
          <div className="flex items-center text-sm font-semibold text-text">
            <span className="flex items-center gap-1.5">
              <Plus className="h-3.5 w-3.5 text-primary" />
              <span>Add a unit</span>
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Input
              id="new-unit-name"
              label="Unit name"
              placeholder="e.g. piece, box, carton"
              value={newUnitName}
              onChange={(event) => setNewUnitName(event.target.value)}
              maxLength={50}
              required
            />
            <Input
              id="new-unit-factor"
              label="Factor"
              type="number"
              step="any"
              min="0.00000001"
              placeholder="1"
              value={conversionFactor}
              onChange={(event) => setConversionFactor(event.target.value)}
            />
            <Input
              id="new-unit-price"
              label="Selling price (optional)"
              type="number"
              step="any"
              min="0"
              placeholder="0.00"
              value={newSellingPrice}
              onChange={(event) => setNewSellingPrice(event.target.value)}
            />
          </div>
          <p className="text-xs text-muted">
            1 {effectiveNewUnitName || 'new unit'} = {conversionFactor || '1'} {baseUnit}.
            Leave the factor at 1 if no conversion is needed.
          </p>

          <div className="flex justify-end pt-1">
            <Button
              type="submit"
              variant="secondary"
              size="sm"
              className="gap-1.5 text-xs"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Unit</span>
            </Button>
          </div>
        </form>

        {/* Modal Action Buttons */}
        <div className="flex items-center justify-end gap-3 pt-3 border-t border-border">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onClose}
            disabled={saveUnitsMutation.isPending}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={handleSave}
            loading={saveUnitsMutation.isPending}
            className="gap-1.5 shadow-sm"
          >
            <CheckCircle2 className="h-4 w-4" />
            <span>Save Units</span>
          </Button>
        </div>
      </div>
    </Modal>
  );
}

