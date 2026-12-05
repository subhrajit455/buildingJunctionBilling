import React, { useEffect } from 'react';
import { useFieldArray, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { AlertCircle, Plus, Trash2 } from 'lucide-react';
import Modal from '../ui/Modal';
import Input from '../ui/Input';
import Button from '../ui/Button';

const additionalUnitSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Unit name is required')
    .max(50, 'Unit name cannot exceed 50 characters')
    .toLowerCase(),
  factor: z.preprocess(
    (value) => (value === '' || value == null ? 1 : value),
    z.coerce.number().positive('Factor must be greater than 0')
  ),
});

const productFormSchema = z
  .object({
    name: z.string().trim().min(1, 'Product name is required'),
    baseUnit: z
      .string()
      .trim()
      .min(1, 'Unit is required')
      .max(50, 'Unit name cannot exceed 50 characters')
      .toLowerCase(),
    additionalUnits: z.array(additionalUnitSchema).default([]),
    hsn: z.string().trim().default(''),
  })
  .superRefine((data, ctx) => {
    const unitNames = [data.baseUnit, ...data.additionalUnits.map((unit) => unit.name)];
    if (new Set(unitNames).size !== unitNames.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Unit names must be unique',
        path: ['additionalUnits'],
      });
    }
  });

export default function ProductModal({
  isOpen,
  onClose,
  onSubmitProduct,
  isSubmitting = false,
  serverError = '',
  initialName = '',
}) {
  const {
    register,
    handleSubmit,
    reset,
    control,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(productFormSchema),
    defaultValues: {
      name: '',
      baseUnit: '',
      additionalUnits: [],
      hsn: '',
    },
  });
  const { fields, append, remove } = useFieldArray({
    control,
    name: 'additionalUnits',
  });

  useEffect(() => {
    if (isOpen) {
      reset({
        name: initialName || '',
        baseUnit: '',
        additionalUnits: [],
        hsn: '',
      });
    }
  }, [isOpen, reset, initialName]);

  const onFormSubmit = (formData) => {
    const normalizedBaseUnit = formData.baseUnit.trim().toLowerCase();

    const payload = {
      name: formData.name.trim(),
      category: 'General',
      hsn: formData.hsn.trim(),
      gstRate: 0,
      minStock: 0,
      baseUnit: normalizedBaseUnit,
      units: [
        { name: normalizedBaseUnit, factor: 1, sellingPrice: 0 },
        ...formData.additionalUnits.map((unit) => ({
          name: unit.name.trim().toLowerCase(),
          factor: Number(unit.factor),
          sellingPrice: 0,
        })),
      ],
    };

    onSubmitProduct(payload);
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Add New Product"
      description="Enter the basics. You can add other units later."
      maxWidth="max-w-lg"
    >
      <form onSubmit={handleSubmit(onFormSubmit)} className="space-y-4">
        {serverError && (
          <div className="flex items-start gap-2.5 rounded border border-danger/30 bg-danger-soft p-3 text-sm text-danger">
            <AlertCircle className="h-5 w-5 flex-shrink-0 mt-0.5" />
            <span>{serverError}</span>
          </div>
        )}

        <div className="space-y-4">
          <Input
            label="Product Name"
            placeholder="e.g. Notebook, cleaning solution, phone charger"
            required
            {...register('name')}
            error={errors.name?.message}
          />

          <Input
            label="Unit"
            placeholder="e.g. piece, kg, litre"
            maxLength={50}
            required
            {...register('baseUnit')}
            error={errors.baseUnit?.message}
          />

          <div className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm font-medium text-text">Extra units (optional)</span>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="gap-1.5"
                onClick={() => append({ name: '', factor: 1 })}
              >
                <Plus className="h-4 w-4" />
                Add unit
              </Button>
            </div>
            {fields.map((field, index) => (
              <div key={field.id} className="grid grid-cols-[1fr_auto] items-end gap-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Input
                    label="Custom unit"
                    placeholder="e.g. box, packet, set"
                    maxLength={50}
                    {...register(`additionalUnits.${index}.name`)}
                    error={
                      errors.additionalUnits?.[index]?.name?.message ||
                      errors.additionalUnits?.message
                    }
                  />
                  <Input
                    label="Factor (defaults to 1)"
                    type="number"
                    min="0.00000001"
                    step="any"
                    {...register(`additionalUnits.${index}.factor`)}
                    error={errors.additionalUnits?.[index]?.factor?.message}
                  />
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  className="min-h-[44px] min-w-[44px] p-2 text-danger"
                  onClick={() => remove(index)}
                  aria-label={`Remove custom unit ${index + 1}`}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            ))}
            {errors.additionalUnits?.message && (
              <p className="text-sm text-danger">{errors.additionalUnits.message}</p>
            )}
          </div>

          <Input
            label="HSN Code (Optional)"
            placeholder="e.g. 2523, 7214"
            {...register('hsn')}
            error={errors.hsn?.message}
          />
          <p className="text-xs text-muted">
            No opening stock quantity is required. Stock starts at zero and updates when you record purchases.
          </p>
        </div>

        {/* Footer Buttons */}
        <div className="flex items-center justify-end gap-3 border-t border-border pt-4">
          <Button
            type="button"
            variant="secondary"
            onClick={onClose}
            disabled={isSubmitting}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            loading={isSubmitting}
          >
            Save Product
          </Button>
        </div>
      </form>
    </Modal>
  );
}
