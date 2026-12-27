import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Check, ChevronRight, Compass } from "lucide-react";
import { Link, useLocation } from "react-router";
import { motion } from "motion/react";
import { PageContainer } from "@/components/layout/PageContainer";
import { PaperCard, ScreenHeader, SectionHeading } from "@/components/ui/design";
import { Input } from "@/components/ui/Input";
import { IncomeScheduleSchema, type IncomeSchedule } from "@/db/schemas/settings";
import { formatExactAmount, parseExactAmount } from "@/lib/money/parseExactAmount";
import { Select } from "@/components/ui/Select";
import { ThemeToggle } from "@/components/ui/ThemeToggle";
import { Skeleton } from "@/components/ui/Skeleton";
import { fadeIn } from "@/components/motion/variants";
import { useLiveSettings } from "@/hooks/useLiveSettings";
import { useSettingsStore } from "@/stores/settingsStore";
import { Button } from "@/components/ui/Button";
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
  const {hash} = useLocation();
  const save = useSettingsStore((s) => s.save);
  const [saveError, setSaveError] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [viewSaving,setViewSaving]=useState(false);
  const [viewError,setViewError]=useState(false);

  const {
    register,
    handleSubmit,
    reset,
    watch,
    formState: { errors, isDirty },
  } = useForm<SettingsFormValues>({
    resolver: zodResolver(settingsSchema),
    defaultValues: { currency: "MXN", ...incomeFormValues() },
  });

  // Re-seed the form whenever the persisted settings change.
  useEffect(() => {
    if (!live) return;
    reset({
      currency: live.currency,
      ...incomeFormValues(live.incomeSchedule),
    });
  }, [live, reset]);

  const frequency = watch("frequency");
  const watchedCurrency = watch("currency");
  const hasSettings = live !== undefined;
  useEffect(() => {
    if (!hasSettings || hash !== "#ingresos-y-moneda") return;
    const heading = document.getElementById("ingresos-y-moneda-titulo");
    heading?.focus({preventScroll:true});
    heading?.scrollIntoView?.({block:"start"});
  }, [hasSettings, hash]);

  async function onSubmit(values: SettingsFormValues): Promise<void> {
    if (!isDirty || submitting) return;
    setSubmitting(true);
    setSavedAt(null);
    setSaveError(false);
    try {
      const schedule = parseSchedule(values);
      await save({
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

  const saveDisabled = !isDirty || submitting;

  return (
    <PageContainer bare>
      <div className="flex flex-col gap-3.5">
        <ScreenHeader
          title="Ajustes"
          back={{ to: "/", label: "Volver" }}
        />

        <PaperCard className="p-5">
          <div className="flex items-center justify-between gap-4">
            <h2 className="text-title font-bold text-primary">Vista con más detalles</h2>
            <button type="button" role="switch" aria-label="Vista con más detalles" aria-checked={live.detailedView??false}
              aria-describedby="detailed-view-help" disabled={viewSaving}
              className={`relative h-8 w-14 shrink-0 rounded-full transition-colors ${live.detailedView?"bg-green-600":"bg-gray-400"}`}
              onClick={async()=>{
                setViewSaving(true);setViewError(false);
                try {await save({detailedView:!live.detailedView});} catch {setViewError(true);} finally {setViewSaving(false);}
              }}>
              <span aria-hidden className={`absolute top-1 left-1 size-6 rounded-full bg-white shadow-sm transition-transform ${live.detailedView?"translate-x-6":""}`}/>
            </button>
          </div>
          <p id="detailed-view-help" className="mt-2 text-aux text-muted">Muestra el flujo de efectivo por quincena, el saldo proyectado después de cada pago y los importes pendientes. Desactívala para volver al resumen de gastos y tarjetas.</p>
          {viewError&&<p role="alert" className="mt-2 text-sm text-danger">No se pudo cambiar la vista.</p>}
        </PaperCard>
        <PaperCard id="ingresos-y-moneda" aria-labelledby="ingresos-y-moneda-titulo" className="p-5">
          <h2 id="ingresos-y-moneda-titulo" tabIndex={-1} className="scroll-m-4 text-title font-bold tracking-tight text-primary">
            Ingresos y moneda
          </h2>
          <p className="mt-1 text-aux text-muted">Configura cuándo cobras para estimar tu balance. No se crean movimientos.</p>

          <form onSubmit={handleSubmit(onSubmit)} className="mt-5 space-y-4" noValidate>
            <div className="grid gap-1.5">
              <label htmlFor="currency" className="text-sm font-semibold">Moneda</label>
              <Select
                id="currency"
                options={CURRENCY_OPTIONS.some(option => option.value === live.currency)
                  ? CURRENCY_OPTIONS
                  : [...CURRENCY_OPTIONS, {value:live.currency,label:live.currency}]}
                aria-describedby="currency-help"
                {...register("currency")}
                invalid={!!errors.currency}
              />
              <p id="currency-help" className="text-xs text-muted">Las tarjetas, pagos fijos y movimientos conservan su moneda original. Comprueba el importe de tu ingreso si cambias la moneda.</p>
              {errors.currency ? <p role="alert" className="text-xs text-danger">{errors.currency.message}</p> : null}
            </div>

            <div className="grid gap-3 border-t border-border-subtle pt-4">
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
            </div>

            <div className="flex flex-col gap-2 pt-1">
              <Button type="submit" disabled={saveDisabled} loading={submitting} size="cta" className="w-full rounded-pill">
                Guardar cambios
              </Button>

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

        <PaperCard className="p-5">
          <SectionHeading title="Apariencia" />
          <p className="mt-1 text-aux text-muted">Elige el tema visual de la aplicación.</p>
          <div className="mt-3"><ThemeToggle size="md" /></div>
        </PaperCard>

        <PaperCard className="p-1">
          <Link to="/recorrido" aria-label="Recorrido de la app" className="flex min-h-14 items-center gap-3 rounded-lg px-4 py-3 text-ink hover:bg-day">
            <span className="grid size-10 shrink-0 place-items-center rounded-full bg-accent-blue-bg text-primary"><Compass className="size-5" aria-hidden /></span>
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">Recorrido de la app</span>
              <span className="block text-aux text-muted">Ingresos, tarjetas y movimientos</span>
            </span>
            <ChevronRight className="size-5 shrink-0 text-muted" aria-hidden />
          </Link>
        </PaperCard>

        <BackupSection />
      </div>
    </PageContainer>
  );
}
