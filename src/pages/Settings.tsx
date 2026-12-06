import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Check } from "lucide-react";
import { motion } from "motion/react";
import { PageContainer } from "@/components/layout/PageContainer";
import { PaperCard, ScreenHeader, SectionHeading } from "@/components/ui/design";
import { Input } from "@/components/ui/Input";
import { IncomeScheduleSchema, type IncomeSchedule } from "@/db/schemas/settings";
import { formatExactAmount, parseExactAmount } from "@/lib/money/parseExactAmount";
import { Select } from "@/components/ui/Select";
import { ThemeToggle } from "@/components/ui/ThemeToggle";
import { CurrencyInput } from "@/components/form/CurrencyInput";
import { Skeleton } from "@/components/ui/Skeleton";
import { fadeIn } from "@/components/motion/variants";
import { useLiveSettings } from "@/hooks/useLiveSettings";
import { useSettingsStore } from "@/stores/settingsStore";
import { centsToDisplay } from "@/lib/money/format";
import { cn } from "@/lib/cn";
import { BackupSection } from "@/features/backup";

const CURRENCY_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "MXN", label: "MXN — Peso mexicano" },
  { value: "USD", label: "USD — Dólar estadounidense" },
  { value: "EUR", label: "EUR — Euro" },
  { value: "COP", label: "COP — Peso colombiano" },
  { value: "ARS", label: "ARS — Peso argentino" },
  { value: "CLP", label: "CLP — Peso chileno" },
  { value: "PEN", label: "PEN — Sol peruano" },
];

const FREQUENCY_OPTIONS = [
  { value: "none", label: "Sin configurar" },
  { value: "weekly", label: "Semanal" },
  { value: "semimonthly", label: "Quincenal" },
  { value: "monthly", label: "Mensual" },
];
const DAY_OPTIONS = Array.from({ length: 31 }, (_, i) => ({
  value: String(i + 1),
  label: 'Día ' + (i + 1),
}));
const LAST_DAY = { value: "end_of_month", label: "Último día del mes" };

const settingsSchema = z.object({
  monthlyLimit: z
    .number({ error: "Ingresa un monto válido" })
    .nonnegative("El límite no puede ser negativo"),
  currency: z.string().length(3, "Código de moneda inválido"),
  frequency: z.enum(["none", "weekly", "semimonthly", "monthly"]),
  incomeAmount: z.string(),
  anchorDate: z.string(),
  firstPayDay: z.string(),
  secondPayDay: z.string(),
  payDay: z.string(),
}).superRefine((values, ctx) => {
  if (values.frequency === "none") return;
  const parsed = parseSchedule(values);
  if (!parsed?.success) {
    for (const issue of parsed?.error.issues ?? []) {
      const field = issue.path[0] === "amountCents" ? "incomeAmount" : issue.path[0];
      ctx.addIssue({
        code: "custom",
        path: [field ?? "frequency"],
        message: field === "incomeAmount"
          ? "Ingresa un importe mayor que cero, con hasta dos decimales."
          : "Ingresa una fecha o un día de cobro válido.",
      });
    }
  }
});

type SettingsFormValues = z.infer<typeof settingsSchema>;

function parseSchedule(values: SettingsFormValues) {
  if (values.frequency === "none") return undefined;
  const dayOrEnd = (value: string) => value === "end_of_month" ? value : Number(value);
  return IncomeScheduleSchema.safeParse({
    frequency: values.frequency,
    amountCents: parseExactAmount(values.incomeAmount),
    anchorDate: values.anchorDate,
    firstPayDay: Number(values.firstPayDay),
    secondPayDay: dayOrEnd(values.secondPayDay),
    payDay: dayOrEnd(values.payDay),
  });
}

function incomeFormValues(schedule?: IncomeSchedule) {
  return {
    frequency: schedule?.frequency ?? "none",
    incomeAmount: schedule ? formatExactAmount(schedule.amountCents) : "",
    anchorDate: schedule?.frequency === "weekly" ? schedule.anchorDate : "",
    firstPayDay: schedule?.frequency === "semimonthly" ? String(schedule.firstPayDay) : "15",
    secondPayDay: schedule?.frequency === "semimonthly" ? String(schedule.secondPayDay) : "end_of_month",
    payDay: schedule?.frequency === "monthly" ? String(schedule.payDay) : "end_of_month",
  } as const;
}

export function Settings(): React.JSX.Element {
  const live = useLiveSettings();
  const save = useSettingsStore((s) => s.save);
  const [saveError, setSaveError] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const {
    register,
    handleSubmit,
    reset,
    setValue,
    watch,
    formState: { errors, isDirty },
  } = useForm<SettingsFormValues>({
    resolver: zodResolver(settingsSchema),
    defaultValues: { monthlyLimit: 0, currency: "MXN", ...incomeFormValues() },
  });

  // Re-seed the form whenever the persisted settings change.
  useEffect(() => {
    if (!live) return;
    reset({
      monthlyLimit: centsToDisplay(live.monthlyLimit),
      currency: live.currency,
      ...incomeFormValues(live.incomeSchedule),
    });
  }, [live, reset]);

  const frequency = watch("frequency");
  const watchedCurrency = watch("currency");
  const watchedMonthlyLimit = watch("monthlyLimit");

  async function onSubmit(values: SettingsFormValues): Promise<void> {
    if (!isDirty || submitting) return;
    setSubmitting(true);
    setSavedAt(null);
    setSaveError(false);
    try {
      // The form works in display units; the store keeps integer cents.
      const cents = Math.round(values.monthlyLimit * 100);
      const schedule = parseSchedule(values);
      await save({
        monthlyLimit: cents,
        currency: values.currency,
        incomeSchedule: schedule?.data,
      });
      setSavedAt(Date.now());
      // Re-seed the form so isDirty flips back to false and the
      // displayed value matches what was persisted.
      reset(values);
    } catch {
      setSaveError(true);
    } finally {
      setSubmitting(false);
    }
  }

  // Loading state — full skeleton so we never flash a 0/default form.
  if (!live) {
    return (
      <PageContainer bare>
        <div className="flex flex-col gap-3.5">
          <ScreenHeader
            title="Ajustes"
            back={{ to: "/", label: "Volver" }}
          />
          <div className="space-y-4">
            <Skeleton className="h-4 w-32" rounded="sm" />
            <Skeleton className="h-12 w-full" rounded="md" />
            <Skeleton className="h-4 w-32" rounded="sm" />
            <Skeleton className="h-12 w-full" rounded="md" />
          </div>
        </div>
      </PageContainer>
    );
  }

  // Gray with secondary text only while there is nothing to save; primary
  // as soon as the form is dirty (REDESIGN §Fase 4 "Ajustes").
  const saveDisabled = !isDirty || submitting;

  return (
    <PageContainer bare>
      <div className="flex flex-col gap-3.5">
        <ScreenHeader
          title="Ajustes"
          back={{ to: "/", label: "Volver" }}
        />

        <PaperCard className="p-5">
          <SectionHeading title="Apariencia" />
          <p className="mt-1 text-aux text-muted">
            Elige el tema visual de la aplicación.
          </p>
          <div className="mt-3">
            <ThemeToggle size="md" />
          </div>
        </PaperCard>

        <PaperCard className="p-5">
          <SectionHeading title="Presupuesto y moneda" />
          <p className="mt-1 text-aux text-muted">
            Define tu límite mensual y la moneda de los montos.
          </p>
          <form
            onSubmit={handleSubmit(onSubmit)}
            className="mt-4 space-y-5"
            noValidate
          >
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="monthlyLimit"
                className="text-sm font-medium text-[var(--color-text-body)]"
              >
                Límite mensual
              </label>
              <CurrencyInput
                id="monthlyLimit"
                value={Math.round((watchedMonthlyLimit ?? 0) * 100)}
                currency={watchedCurrency || live.currency}
                onChangeCents={(cents) =>
                  setValue("monthlyLimit", cents / 100, { shouldDirty: true })
                }
                invalid={!!errors.monthlyLimit}
              />
              {errors.monthlyLimit ? (
                <p
                  role="alert"
                  className="text-xs text-[var(--color-danger)] mt-1"
                >
                  {errors.monthlyLimit.message}
                </p>
              ) : (
                <p className="text-xs text-[var(--color-text-muted)]">
                  Este límite se conserva en tus respaldos. El inicio usa el tope de cada tarjeta.
                </p>
              )}
              {/* Hidden field for react-hook-form registration; the
                  CurrencyInput is the visible controlled surface. */}
              <input type="hidden" {...register("monthlyLimit")} />
            </div>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="currency"
                className="text-sm font-medium text-[var(--color-text-body)]"
              >
                Moneda
              </label>
              <Select
                id="currency"
                options={CURRENCY_OPTIONS}
                value={watchedCurrency}
                onChange={(e) =>
                  setValue("currency", e.target.value, { shouldDirty: true })
                }
                invalid={!!errors.currency}
              />
              {errors.currency ? (
                <p
                  role="alert"
                  className="text-xs text-[var(--color-danger)] mt-1"
                >
                  {errors.currency.message}
                </p>
              ) : null}
              <input type="hidden" {...register("currency")} />
            </div>

            <fieldset className="grid gap-3 border-t border-border-subtle pt-5">
              <SectionHeading title="Ingresos recurrentes" />
              <p className="text-aux text-muted">Estima cuánto recibirás para cubrir tus compromisos. No crea movimientos.</p>
              <div className="grid gap-1.5">
                <label htmlFor="income-frequency" className="text-sm font-medium">Frecuencia de cobro</label>
                <Select id="income-frequency" options={FREQUENCY_OPTIONS} {...register("frequency")} />
              </div>
              {frequency !== "none" ? (
                <div className="grid gap-3">
                  <div className="grid gap-1.5">
                    <label htmlFor="income-amount" className="text-sm font-medium">Ingreso neto por cobro</label>
                    <Input
                      id="income-amount"
                      inputMode="decimal"
                      leftAddon={<span className="text-xs uppercase">{watchedCurrency}</span>}
                      invalid={!!errors.incomeAmount}
                      {...register("incomeAmount")}
                    />
                    {errors.incomeAmount ? <p role="alert" className="text-xs text-danger">{errors.incomeAmount.message}</p> : null}
                  </div>
                  {frequency === "weekly" ? (
                    <div className="grid gap-1.5">
                      <label htmlFor="income-anchor-date" className="text-sm font-medium">Fecha de referencia</label>
                      <Input
                        id="income-anchor-date"
                        type="date"
                        invalid={!!errors.anchorDate}
                        aria-describedby="income-weekly-help"
                        {...register("anchorDate")}
                      />
                      <p id="income-weekly-help" className="text-xs text-muted">Elige una fecha en la que recibes un cobro semanal.</p>
                      {errors.anchorDate ? <p role="alert" className="text-xs text-danger">{errors.anchorDate.message}</p> : null}
                    </div>
                  ) : frequency === "semimonthly" ? (
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="grid gap-1.5">
                        <label htmlFor="income-first-day" className="text-sm font-medium">Primer día de cobro</label>
                        <Select id="income-first-day" options={DAY_OPTIONS.slice(0, 15)} {...register("firstPayDay")} />
                      </div>
                      <div className="grid gap-1.5">
                        <label htmlFor="income-second-day" className="text-sm font-medium">Segundo día de cobro</label>
                        <Select id="income-second-day" options={[...DAY_OPTIONS.slice(15), LAST_DAY]} {...register("secondPayDay")} />
                      </div>
                    </div>
                  ) : (
                    <div className="grid gap-1.5">
                      <label htmlFor="income-pay-day" className="text-sm font-medium">Día de cobro</label>
                      <Select id="income-pay-day" options={[...DAY_OPTIONS, LAST_DAY]} {...register("payDay")} />
                    </div>
                  )}
                </div>
              ) : null}
            </fieldset>

            <div className="flex flex-col gap-2 pt-1">
              <button
                type="submit"
                disabled={saveDisabled}
                className={cn(
                  "h-[52px] w-full rounded-full text-base font-bold transition-colors duration-fast ease-out-soft",
                  saveDisabled
                    ? "cursor-default bg-segment text-text-secondary"
                    : "bg-button text-hero-text hover:bg-primary-hover active:scale-[0.98]",
                )}
              >
                Guardar cambios
              </button>

              {saveError ? <p role="alert" className="text-sm text-danger">No se pudieron guardar los cambios. Intenta de nuevo.</p> : null}
              {savedAt && !isDirty ? (
                <motion.span
                  key={savedAt}
                  initial="hidden"
                  animate="visible"
                  variants={fadeIn}
                  role="status"
                  className="inline-flex items-center justify-center gap-1.5 text-aux font-semibold text-positive"
                >
                  <Check className="size-4" aria-hidden />
                  Cambios guardados
                </motion.span>
              ) : null}
            </div>
          </form>
        </PaperCard>

        <BackupSection />
      </div>
    </PageContainer>
  );
}
