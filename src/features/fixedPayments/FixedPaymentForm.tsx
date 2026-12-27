import { useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { Chip, PaperCard } from "@/components/ui/design";
import { AmountInput } from "@/components/form/AmountInput";
import { useLiveCards } from "@/hooks/useLiveCards";
import { useFixedPaymentsStore } from "@/stores/fixedPaymentsStore";
import { useSettingsStore } from "@/stores/settingsStore";
import { firstFixedPaymentDate } from "@/engine/fixedPayments";
import { formatDate } from "@/lib/date/format";
import { getMsiMonthlyAmount } from "@/engine/msi";
import { formatCurrency } from "@/lib/money/format";
import type { FixedPayment, FixedPaymentInput } from "@/db/schemas/fixedPayment";
import { METHOD_LABEL, PERIOD_LABEL } from "./types";

const fixedPaymentFormSchema = z.object({
  amount: z.number().int().positive("Ingresa un monto mayor que cero"),
  description: z.string().trim().min(1, "Ingresa una descripción").max(120, "Máximo 120 caracteres"),
  paymentDay: z.number({ error: "Ingresa un día entre 1 y 31" }).int().min(1).max(31),
  period: z.enum(["monthly", "bimonthly", "quarterly"]),
  category: z.string().trim().max(60),
  paymentMethod: z.enum(["cash", "debit", "credit", "transfer"]),
  cardId: z.string(),
  msiMonths: z.number().int().min(1).max(48).optional(),
}).superRefine((values, ctx) => {
  if (usesCard(values.paymentMethod) && !z.uuid().safeParse(values.cardId).success) {
    ctx.addIssue({ path: ["cardId"], code: "custom", message: "Selecciona una tarjeta" });
  }
});

type FormValues = z.infer<typeof fixedPaymentFormSchema>;
type Method = FixedPayment["paymentMethod"];

const PERIOD_OPTIONS = (Object.keys(PERIOD_LABEL) as FixedPayment["period"][])
  .map((period) => ({ value: period, label: PERIOD_LABEL[period] }));
const METHODS: Method[] = ["cash", "transfer", "debit", "credit"];
const MSI_OPTIONS = [
  { value: "", label: "Sin meses sin intereses" },
  ...Array.from({ length: 48 }, (_, i) => ({
    value: String(i + 1),
    label: i === 0 ? "1 mes" : `${i + 1} meses`,
  })),
];

const LEGEND = "mb-1.5 text-aux font-semibold text-muted";
const LABEL = "text-aux font-semibold text-muted";

function usesCard(method: Method): method is "debit" | "credit" {
  return method === "debit" || method === "credit";
}

export interface FixedPaymentFormProps {
  fixedPayment?: FixedPayment | undefined;
  onSaved: () => void;
  onCancel: () => void;
  onSavingChange?: (saving: boolean) => void;
}

export function FixedPaymentForm({
  fixedPayment,
  onSaved,
  onCancel,
  onSavingChange,
}: FixedPaymentFormProps): React.JSX.Element {
  const isEdit = !!fixedPayment;
  const create = useFixedPaymentsStore((s) => s.create);
  const update = useFixedPaymentsStore((s) => s.update);
  const currency = useSettingsStore((s) => s.settings?.currency ?? "MXN");
  const cards = useLiveCards();
  const pending = useRef(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(false);

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    formState: { isDirty },
  } = useForm<FormValues>({
    resolver: zodResolver(fixedPaymentFormSchema),
    defaultValues: fixedPaymentToFormValues(fixedPayment),
  });

  const values = watch();
  const { amount, paymentMethod, cardId, msiMonths } = values;
  const needsCard = usesCard(paymentMethod);
  const availableCards = (cards ?? []).filter((card) => (!card.currency||card.currency===currency)&&card.cardType === paymentMethod &&
    (!card.archived || card.id === fixedPayment?.cardId));
  const validSelectedCard = availableCards.some((card) => card.id === cardId);
  const monthlyPreview = paymentMethod === "credit" && msiMonths && amount > 0
    ? getMsiMonthlyAmount(amount, msiMonths)
    : null;
  const issue = !Number.isSafeInteger(amount) || amount <= 0
    ? "Ingresa un monto mayor que cero."
    : !values.description.trim() ? "Ingresa una descripción."
    : !Number.isInteger(values.paymentDay) || values.paymentDay < 1 || values.paymentDay > 31
      ? "Ingresa un día del mes entre 1 y 31."
    : needsCard && !validSelectedCard ? (
      cards === undefined ? "Cargando tarjetas…"
      : availableCards.length === 0 ? `Agrega una tarjeta de ${METHOD_LABEL[paymentMethod].toLowerCase()} en Tarjetas.`
      : "Selecciona una tarjeta."
    ) : !fixedPaymentFormSchema.safeParse(values).success ? "Revisa los datos del pago fijo." : null;

  function changeMethod(next: Method) {
    if (next === paymentMethod || pending.current) return;
    setValue("paymentMethod", next, { shouldDirty: true });
    // Do not keep a hidden card or installment from a different method.
    setValue("cardId", "", { shouldDirty: true });
    setValue("msiMonths", undefined, { shouldDirty: true });
  }

  async function onSubmit(submitted: FormValues): Promise<void> {
    if (pending.current || issue !== null || (isEdit && !isDirty)) return;
    pending.current = true;
    setSaving(true);
    setSaveError(false);
    onSavingChange?.(true);

    const input: FixedPaymentInput = {
      amount: submitted.amount,
      description: submitted.description,
      paymentDay: submitted.paymentDay,
      period: submitted.period,
      paymentMethod: submitted.paymentMethod,
      // Patch must contain these fields, even when undefined, to remove old values on edit.
      category: submitted.category || undefined,
      cardId: usesCard(submitted.paymentMethod) ? submitted.cardId : undefined,
      msiMonths: submitted.paymentMethod === "credit" ? submitted.msiMonths : undefined,
    };

    try {
      if (fixedPayment) {
        await update(fixedPayment.id, input);
      } else {
        await create(input);
      }
    } catch {
      setSaveError(true);
      return;
    } finally {
      pending.current = false;
      setSaving(false);
      onSavingChange?.(false);
    }
    onSaved();
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-4 pb-[env(safe-area-inset-bottom)]" noValidate>
      <fieldset disabled={saving} className="flex min-w-0 flex-col gap-4">
        <legend className="sr-only">Datos del pago fijo</legend>
        <PaperCard className="flex flex-col bg-accent-card p-4 sm:p-5">
          <label htmlFor="fp-amount" className={LEGEND}>Monto</label>
          <AmountInput id="fp-amount" currency={currency} value={amount}
            onChangeCents={(cents) => setValue("amount", cents, { shouldDirty: true })} />
          {monthlyPreview !== null && msiMonths ? (
            <p aria-live="polite" className="mt-2 text-aux text-muted">
              Cuota mensual de cada cargo: <strong className="text-ink">{formatCurrency(monthlyPreview, currency)}</strong> durante {msiMonths} meses. Si el cargo es recurrente, las cuotas se pueden acumular.
            </p>
          ) : null}
        </PaperCard>

        <PaperCard className="flex flex-col gap-4 p-4 sm:p-5">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="fp-description" className={LABEL}>Descripción</label>
            <Input id="fp-description" placeholder="Renta, Netflix, luz…" maxLength={120}
              autoComplete="off" {...register("description")} />
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="fp-category" className={LABEL}>
              Categoría <span className="font-normal">(opcional)</span>
            </label>
            <Input id="fp-category" placeholder="Hogar, entretenimiento…" maxLength={60}
              autoComplete="off" {...register("category")} />
          </div>

          <fieldset className="min-w-0 border-t border-border-subtle pt-2">
            <legend className={LEGEND}>Método de pago</legend>
            <div className="flex flex-wrap gap-2">
              {METHODS.map((method) => (
                <Chip key={method} variant="inset" active={paymentMethod === method}
                  className="px-4" onClick={() => changeMethod(method)}>
                  {METHOD_LABEL[method]}
                </Chip>
              ))}
            </div>
            {needsCard ? (
              <div className="mt-3 flex flex-col gap-1.5">
                <label htmlFor="fp-card" className={LABEL}>Tarjeta de {METHOD_LABEL[paymentMethod].toLowerCase()}</label>
                <Select id="fp-card" options={availableCards.map((card) => ({
                  value: card.id,
                  label: card.archived ? `${card.bank} (archivada)` : card.bank,
                }))} value={validSelectedCard ? cardId : ""}
                  placeholder={cards === undefined ? "Cargando…" : availableCards.length === 0 ? "No hay tarjetas disponibles" : "Selecciona una tarjeta"}
                  disabled={cards === undefined || availableCards.length === 0}
                  onChange={(event) => setValue("cardId", event.target.value, { shouldDirty: true })} />
              </div>
            ) : null}
            {paymentMethod === "credit" ? (
              <div className="mt-3 flex flex-col gap-1.5">
                <label htmlFor="fp-msi" className={LABEL}>
                  Meses sin intereses <span className="font-normal">(opcional)</span>
                </label>
                <Select id="fp-msi" options={MSI_OPTIONS} value={msiMonths?.toString() ?? ""}
                  onChange={(event) => setValue("msiMonths", event.target.value ? Number(event.target.value) : undefined, { shouldDirty: true })} />
              </div>
            ) : null}
          </fieldset>
        </PaperCard>

        <PaperCard className="flex flex-col gap-3 p-4 sm:p-5">
          <h3 className="text-sm font-semibold text-ink">Programación</h3>
          <div className="grid grid-cols-1 gap-2.5 min-[360px]:grid-cols-2 sm:gap-4">
            <div className="flex min-w-0 flex-col gap-1.5">
              <label htmlFor="fp-payment-day" className={LABEL}>Día del mes</label>
              <Input id="fp-payment-day" type="number" inputMode="numeric" min={1} max={31}
                {...register("paymentDay", { valueAsNumber: true })} />
            </div>
            <div className="flex min-w-0 flex-col gap-1.5">
              <label htmlFor="fp-period" className={LABEL}>Frecuencia</label>
              <Select id="fp-period" options={PERIOD_OPTIONS} {...register("period")} />
            </div>
          </div>
          {!isEdit && Number.isInteger(values.paymentDay)&&values.paymentDay>=1&&values.paymentDay<=31&&<p className="text-xs text-muted">Primer cargo previsto: {formatDate(firstFixedPaymentDate(values.paymentDay))}.</p>}
        </PaperCard>
      </fieldset>

      <div className="flex flex-col gap-2">
        {saveError ? (
          <p role="alert" className="rounded-md bg-danger-bg px-4 py-3 text-sm font-semibold text-danger">
            No se pudo guardar el pago fijo. Tus datos siguen aquí; puedes reintentar.
          </p>
        ) : null}
        {issue !== null ? <p aria-live="polite" className="text-center text-aux text-muted">{issue}</p> : null}
        <Button type="submit" size="cta" className="h-[52px] w-full rounded-full font-bold"
          disabled={issue !== null || (isEdit && !isDirty)} loading={saving}>
          {saving ? "Guardando…" : saveError ? "Reintentar guardado" : isEdit ? "Guardar cambios" : "Guardar pago fijo"}
        </Button>
        <Button type="button" variant="ghost" className="w-full rounded-full" onClick={onCancel} disabled={saving}>
          Cancelar
        </Button>
      </div>
    </form>
  );
}

function fixedPaymentToFormValues(fp: FixedPayment | undefined): FormValues {
  return {
    amount: fp?.amount ?? 0,
    description: fp?.description ?? "",
    paymentDay: fp?.paymentDay ?? 1,
    period: fp?.period ?? "monthly",
    category: fp?.category ?? "",
    paymentMethod: fp?.paymentMethod ?? "cash",
    cardId: fp && usesCard(fp.paymentMethod) ? fp.cardId ?? "" : "",
    msiMonths: fp?.paymentMethod === "credit" ? fp.msiMonths : undefined,
  };
}
