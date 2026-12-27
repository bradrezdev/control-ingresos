/**
 * TransactionForm — control-ingresos (redesign, T7)
 *
 * Single create/edit entry form for any transaction (Gasto / Ingreso /
 * A meses), equivalent to the prototype's `#entry-screen`. Used by the
 * full-screen "Nueva transacción" page AND by the Movimientos edit
 * sheet — there is exactly one form and one submit path
 * (`useTransactionSubmit`).
 *
 * Layout per prototype `.ref-entry`:
 *   - SegmentedControl for the type (Gasto · Ingreso · A meses)
 *   - Big amount input (44/800, `$` prefix) with the MSI quota notice
 *   - PaperCard with descripción, plazo (quick grid + "Otro"), categoría
 *     chips (live data + free input), tarjeta/cuenta chips, fecha row
 *     and the "Primera cuota" disclosure (MSI)
 *   - Fixed save block: gray+disabled with an explanatory hint until the
 *     zod schema validates, primary when valid, error + "Reintentar" on
 *     a failed save
 *
 * Validation is the same zod schema as before (S9: conserva las
 * validaciones) with es-MX tuteo messages; the hint surfaces the first
 * issue by field priority, exactly like the prototype's `issue()`.
 */
import { useEffect, useId, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Link } from "react-router";
import { parseISO } from "date-fns";
import { Chip, PaperCard, SegmentedControl } from "@/components/ui/design";
import { AmountInput } from "@/components/form/AmountInput";
import { isInternal, NON_CONSUMPTION_CATEGORIES, plannedIncomeEvents } from "@/engine/planning";
import { isoOf, parseIsoDay, purchaseDueDate } from "@/engine/wallet";
import { getMsiMonthlyAmount, MSI_TERMS } from "@/engine/msi";
import { formatDayAndMonth, toIsoDateString } from "@/lib/date/format";
import { formatCurrency } from "@/lib/money/format";
import { cn } from "@/lib/cn";
import { PurchaseSimulation, type PurchaseSimulationContext } from "./PurchaseSimulation";
import type { Card } from "@/db/schemas/card";
import type { CashFlow, IncomeSchedule } from "@/db/schemas/settings";
import type { MsiTerm, Transaction } from "@/db/schemas/transaction";

/** Domain term range (engine `MSI_TERMS`: 1–48). The quick grid is only presentation (L8). */
const MIN_TERM = MSI_TERMS[0] ?? 1;
const MAX_TERM = MSI_TERMS[MSI_TERMS.length - 1] ?? 48;
const TERM_RANGE_MESSAGE = `Elige un plazo de ${MIN_TERM} a ${MAX_TERM} meses`;

/** Quick-pick terms shown in the 4-column grid (REDESIGN §Fase 2.9 + L8). */
const QUICK_TERMS: readonly number[] = [4, 10, 12, 15, 18, 24];

const dateField = z.iso.date();
const msiTerm = z.int().min(MIN_TERM).max(MAX_TERM);

const transactionFormFields = z.object({
  type: z.enum(["income", "expense", "expense_msi"]),
  amount: z.int({ error: "Ingresa un monto válido" }).positive("Falta el monto"),
  description: z.string().trim().min(1, "Falta la descripción").max(120, "Máximo 120 caracteres"),
  date: z.iso.date({ error: "Elige una fecha válida" }),
  category: z.string().trim().max(60, "La categoría admite hasta 60 caracteres").optional(),
  paymentMethod: z.enum(["cash", "debit", "credit", "transfer"]),
  cardId: z.string().optional(),
  msiMonths: z.number().optional(),
  msiStartDate: z.string().optional(),
  incomeOccurrence: z.union([z.iso.date(), z.literal("extra"), z.literal("legacy"), z.literal("choose")]).optional(),
});

function availableIncomeOccurrences(date:string|undefined,schedule:IncomeSchedule|undefined,flow:CashFlow|undefined,currency:string) {
  if(!dateField.safeParse(date).success)return [];
  const actual=parseIsoDay(date!);
  return [-1,0,1].flatMap(offset=>plannedIncomeEvents(schedule,
    new Date(Date.UTC(actual.getUTCFullYear(),actual.getUTCMonth()+offset,1)),flow,currency));
}

function transactionFormSchema(cards: readonly Card[], currentCardId: string|undefined, schedule:IncomeSchedule|undefined, flow:CashFlow|undefined, currency:string) {
  return transactionFormFields.superRefine((values, ctx) => {
    if(values.type==="income"&&values.incomeOccurrence==="choose"&&availableIncomeOccurrences(values.date,schedule,flow,currency).length)
      ctx.addIssue({code:"custom",path:["incomeOccurrence"],message:"Indica si corresponde a un cobro previsto o es adicional"});
    if (values.type === "expense_msi") {
      if (values.msiMonths === undefined) {
        ctx.addIssue({ code: "custom", path: ["msiMonths"], message: "Elige un plazo" });
      } else if (!msiTerm.safeParse(values.msiMonths).success) {
        ctx.addIssue({ code: "custom", path: ["msiMonths"], message: TERM_RANGE_MESSAGE });
      }
      if (values.paymentMethod !== "credit") {
        ctx.addIssue({ code: "custom", path: ["paymentMethod"], message: "MSI requiere tarjeta de crédito" });
      }
    }
    if (values.type === "income" && values.paymentMethod !== "cash" && values.paymentMethod !== "transfer") {
      ctx.addIssue({ code: "custom", path: ["paymentMethod"], message: "Elige efectivo o transferencia para el ingreso" });
    }
    if ((values.paymentMethod === "credit" || values.paymentMethod === "debit") && !values.cardId) {
      ctx.addIssue({ code: "custom", path: ["cardId"], message: "Elige una tarjeta" });
    } else if (
      (values.paymentMethod === "credit" || values.paymentMethod === "debit") &&
      values.cardId &&
      values.cardId !== currentCardId &&
      !cards.some((card) => card.id === values.cardId && card.cardType === values.paymentMethod)
    ) {
      ctx.addIssue({ code: "custom", path: ["cardId"], message: "Elige una tarjeta disponible" });
    }
    if (values.type === "expense_msi" && (!dateField.safeParse(values.msiStartDate).success || (values.msiStartDate??"")<values.date)) {
      ctx.addIssue({ code: "custom", path: ["msiStartDate"], message: "Revisa la fecha de la primera cuota" });
    }
  });
}

type TransactionFormValues = z.infer<typeof transactionFormFields>;

const TYPE_OPTIONS = [
  { value: "expense", label: "Gasto" },
  { value: "income", label: "Ingreso" },
  { value: "expense_msi", label: "A meses" },
] as const;

interface AccountOption {
  key: string;
  label: string;
  method: TransactionFormValues["paymentMethod"];
  card?: Card;
}

function accountOptionsFor(
  type: TransactionFormValues["type"],
  cards: readonly Card[],
): AccountOption[] {
  if (type === "expense_msi") {
    return cards
      .filter((card) => card.cardType === "credit")
      .map((card) => ({
        key: `card-${card.id}`,
        label: card.bank,
        method: "credit" as const,
        card,
      }));
  }
  const cardOptions: AccountOption[] =
    type === "income"
      ? []
      : cards.map((card) => ({
          key: `card-${card.id}`,
          label: card.bank,
          method: card.cardType === "credit" ? ("credit" as const) : ("debit" as const),
          card,
        }));
  return [
    ...cardOptions,
    { key: "cash", label: "Efectivo", method: "cash" as const },
    { key: "transfer", label: "Transferencia", method: "transfer" as const },
  ];
}

export interface TransactionFormValues_Output {
  type: Transaction["type"];
  amount: number;
  description: string;
  date: string;
  category: string | undefined;
  paymentMethod: Transaction["paymentMethod"];
  cardId: string | undefined;
  msiMonths: MsiTerm | undefined;
  msiStartDate: string | undefined;
  incomeOccurrence?: string | null | undefined;
}

export interface TransactionFormProps {
  transaction?: Transaction | undefined;
  currency: string;
  /** Live cards for the payment chips (useLiveCards). */
  cards?: readonly Card[];
  /** Categories already in use, derived from live transactions. */
  suggestedCategories?: readonly string[];
  onSubmit: (values: TransactionFormValues_Output) => Promise<void> | void;
  onCancel?: () => void;
  simulation?: PurchaseSimulationContext | undefined;
  incomeSchedule?: IncomeSchedule | undefined;
  cashFlow?: CashFlow | undefined;
}

const fieldInputClass =
  "h-12 w-full rounded-md border-[1.5px] border-border-strong bg-surface px-3.5 text-body font-medium placeholder:text-muted";
const legendClass = "mb-2 text-aux font-semibold text-muted";

export function TransactionForm({
  transaction,
  currency,
  cards = [],
  suggestedCategories = [],
  onSubmit,
  onCancel,
  simulation,
  incomeSchedule,
  cashFlow,
}: TransactionFormProps): React.JSX.Element {
  const isEdit = !!transaction;
  const currentCardId = transaction && "cardId" in transaction ? transaction.cardId : undefined;
  const availableCards = cards.filter((card) => (!card.currency||card.currency===currency)&&!card.archived || card.id === currentCardId);
  const schema = transactionFormSchema(availableCards, currentCardId,incomeSchedule,cashFlow,currency);

  const uid = useId();
  const amountInputId = `tx-amount-${uid}`;
  const descriptionId = `tx-desc-${uid}`;
  const otherTermId = `tx-term-${uid}`;
  const categoryId = `tx-category-${uid}`;
  const firstDateId = `tx-first-${uid}`;

  const [saveError, setSaveError] = useState<string | null>(null);
  const [otherTerm, setOtherTerm] = useState<boolean>(() =>
    transaction?.type === "expense_msi"
      ? !QUICK_TERMS.includes(transaction.msiMonths)
      : false,
  );

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    reset,
    formState: { isSubmitting, isDirty },
  } = useForm<TransactionFormValues>({
    resolver: zodResolver(schema),
    defaultValues: defaultsFor(transaction),
  });

  const manualFirstDate=useRef(transaction?.type==="expense_msi");
  // Reset when the edit sheet receives a different transaction.
  useEffect(() => {
    reset(defaultsFor(transaction));
    manualFirstDate.current=transaction?.type==="expense_msi";
    setOtherTerm(
      transaction?.type === "expense_msi"
        ? !QUICK_TERMS.includes(transaction.msiMonths)
        : false,
    );
    setSaveError(null);
  }, [transaction, reset]);

  const watchedType = watch("type");
  const watchedMethod = watch("paymentMethod");
  const watchedCardId = watch("cardId");
  const watchedAmount = watch("amount");
  const watchedMsiMonths = watch("msiMonths");
  const watchedDate = watch("date");
  const watchedMsiStartDate = watch("msiStartDate");
  const watchedCategory = watch("category");
  const watchedDescription = watch("description");
  const watchedOccurrence = watch("incomeOccurrence") ?? "choose";
  const plannedDates = availableIncomeOccurrences(watchedDate,incomeSchedule,cashFlow,currency);
  const occurrenceOptions=plannedDates.map(row=>({value:row.date,label:`${row.date.split("-").reverse().join("/")} · ${formatCurrency(row.amountCents,currency)}`}));
  // Preserve a previously selected occurrence when the recurring schedule
  // changes, rather than quietly relinking a historical transaction.
  if(watchedOccurrence!=="extra"&&watchedOccurrence!=="legacy"&&watchedOccurrence!=="choose"&&!occurrenceOptions.some(row=>row.value===watchedOccurrence))
    occurrenceOptions.push({value:watchedOccurrence,label:`${watchedOccurrence.split("-").reverse().join("/")} · Cobro vinculado`});

  const showInternalCategories = watchedType === "expense" && watchedMethod === "transfer";
  const categories = showInternalCategories
    ? [...new Set([...NON_CONSUMPTION_CATEGORIES, ...suggestedCategories])]
    : suggestedCategories.filter(category => !NON_CONSUMPTION_CATEGORIES.some(label => label === category));
  const isMsi = watchedType === "expense_msi";
  const accountOptions = accountOptionsFor(watchedType, availableCards);

  // El campo `amount` del form contiene centavos enteros (mismo contrato que
  // la storage layer — ADR-03). AmountInput emite cents directamente.
  const amountCents =
    typeof watchedAmount === "number" && Number.isFinite(watchedAmount)
      ? Math.round(watchedAmount)
      : 0;

  const monthlyQuotaCents =
    isMsi &&
    amountCents > 0 &&
    typeof watchedMsiMonths === "number" &&
    Number.isInteger(watchedMsiMonths) &&
    watchedMsiMonths >= MIN_TERM &&
    watchedMsiMonths <= MAX_TERM
      ? getMsiMonthlyAmount(amountCents, watchedMsiMonths)
      : null;

  const previewValidation = schema.safeParse({
    type: watchedType,
    amount: watchedAmount,
    description: watchedDescription ?? "",
    date: watchedDate ?? "",
    category: watchedCategory,
    paymentMethod: watchedMethod,
    cardId: watchedCardId,
    msiMonths: watchedMsiMonths,
    msiStartDate: watchedMsiStartDate,
    incomeOccurrence: watchedOccurrence,
  });
  const issue = previewValidation.success ? null : previewValidation.error.issues[0]?.message ?? "Revisa los datos del movimiento";
  const formInvalid = issue !== null;

  function suggestFirstDate(card:Card|undefined,date:string) {
    if(manualFirstDate.current||card?.cardType!=="credit"||!dateField.safeParse(date).success)return;
    setValue("msiStartDate",isoOf(purchaseDueDate(card,parseIsoDay(date))),{shouldDirty:true});
  }

  function selectType(next: string): void {
    const type = next as TransactionFormValues["type"];
    setValue("type", type, { shouldDirty: true });
    if(type==="expense_msi")suggestFirstDate(availableCards.find(c=>c.id===watchedCardId),watchedDate??"");
    if (type === "expense_msi" && watchedMethod !== "credit") {
      setValue("paymentMethod", "credit", { shouldDirty: true });
      setValue("cardId", "", { shouldDirty: true });
    } else if (
      (type === "income" && watchedMethod !== "cash" && watchedMethod !== "transfer") ||
      (type === "expense" && watchedMethod === "credit" && !watchedCardId)
    ) {
      selectAccountOption({ key: "cash", label: "Efectivo", method: "cash" });
    }
    if (type !== "expense" && isInternal(watchedCategory)) {
      setValue("category", "", { shouldDirty: true });
    }
  }

  function selectAccountOption(option: AccountOption): void {
    setValue("paymentMethod", option.method, { shouldDirty: true });
    setValue("cardId", option.card?.id ?? "", { shouldDirty: true });
    if(isMsi)suggestFirstDate(option.card,watchedDate??"");
    if (option.method !== "transfer" && isInternal(watchedCategory)) {
      setValue("category", "", { shouldDirty: true });
    }
  }

  function selectQuickTerm(term: number): void {
    setOtherTerm(false);
    setValue("msiMonths", term, { shouldDirty: true });
  }

  function selectOtherTerm(): void {
    setOtherTerm(true);
    setValue("msiMonths", undefined, { shouldDirty: true });
  }

  function onOtherTermChange(raw: string): void {
    const parsed = raw === "" ? undefined : Number(raw);
    setValue(
      "msiMonths",
      parsed !== undefined && Number.isFinite(parsed) ? parsed : undefined,
      { shouldDirty: true },
    );
  }

  async function handleFormSubmit(values: TransactionFormValues): Promise<void> {
    setSaveError(null);
    if (!isDirty && isEdit) {
      onCancel?.();
      return;
    }
    // R-4 (bug 4): pasamos el string YYYY-MM-DD directo, sin round-trip
    // por Date/toISOString (que producía el drift de +1 día en UTC-).
    try {
      await onSubmit({
        type: values.type,
        amount: values.amount,
        description: values.description.trim(),
        date: values.date,
        category: values.category?.trim() || undefined,
        paymentMethod: values.paymentMethod,
        cardId: values.cardId || undefined,
        msiMonths: values.type === "expense_msi" ? values.msiMonths : undefined,
        msiStartDate: values.type === "expense_msi" ? values.msiStartDate : undefined,
        ...(values.type==="income"?{incomeOccurrence:values.incomeOccurrence==="legacy"?undefined:values.incomeOccurrence==="extra"||values.incomeOccurrence==="choose"||!values.incomeOccurrence?null:values.incomeOccurrence}:{}),
      });
    } catch {
      setSaveError("No se pudo guardar el movimiento en este dispositivo. Tus datos siguen en el formulario.");
    }
  }

  const submit = handleSubmit(handleFormSubmit, (errors) => {
    setSaveError(Object.values(errors).find((error) => error?.message)?.message ?? "Revisa los datos del movimiento.");
  });

  const dayCaption = dateCaption(watchedDate);
  const firstCaption = dateCaption(watchedMsiStartDate);

  return (
    <form
      onSubmit={submit}
      noValidate
      className="flex min-h-full w-full flex-col gap-3.5"
    >
      <SegmentedControl
        options={TYPE_OPTIONS.map((option) => ({ ...option }))}
        value={watchedType}
        onChange={selectType}
        aria-label="Tipo de movimiento"
      />

      <PaperCard className="flex flex-col bg-accent-card p-5">
        <label htmlFor={amountInputId} className={legendClass}>
          Monto
        </label>
        <AmountInput
          id={amountInputId}
          currency={currency}
          value={amountCents}
          onChangeCents={(cents) =>
            setValue("amount", cents, { shouldDirty: true })
          }
        />
        {isMsi ? (
          <p aria-live="polite" className="mt-2 text-aux text-muted">
            {monthlyQuotaCents !== null
              ? `Cuota mensual: ${formatCurrency(monthlyQuotaCents, currency)}`
              : "Cuota mensual: se calcula con el monto y el plazo"}
          </p>
        ) : null}
      </PaperCard>

      <PaperCard className="flex flex-col gap-[18px] p-5">
        <div className="flex flex-col">
          <label htmlFor={descriptionId} className={legendClass}>
            Descripción
          </label>
          <input
            id={descriptionId}
            type="text"
            placeholder="¿En qué fue?"
            maxLength={120}
            autoComplete="off"
            className={fieldInputClass}
            {...register("description")}
          />
        </div>

        {watchedType==="income"&&(occurrenceOptions.length>0||watchedOccurrence==="legacy")&&(
          <div className="flex flex-col">
            <label className={legendClass} htmlFor={`income-occurrence-${uid}`}>Tipo de ingreso</label>
            <select id={`income-occurrence-${uid}`} className={fieldInputClass} {...register("incomeOccurrence")}>
              <option value="choose" disabled>Selecciona el tipo de ingreso</option>
              {watchedOccurrence==="legacy"&&<option value="legacy">Sin clasificar (registro anterior)</option>}
              <option value="extra">Ingreso adicional</option>
              {occurrenceOptions.map(option=><option key={option.value} value={option.value}>Cobro previsto: {option.label}</option>)}
            </select>
            <p className="mt-2 text-xs text-muted">Vincula tu sueldo o ingreso recurrente al cobro previsto para no sumarlo dos veces. Los demás ingresos se suman por separado.</p>
          </div>
        )}

        {isMsi ? (
          <fieldset className="flex flex-col">
            <legend className={legendClass}>Plazo en meses</legend>
            <div className="grid grid-cols-4 gap-2">
              {QUICK_TERMS.map((term) => (
                <Chip
                  key={term}
                  variant="inset"
                  active={!otherTerm && watchedMsiMonths === term}
                  onClick={() => selectQuickTerm(term)}
                >
                  {term}
                </Chip>
              ))}
              <Chip variant="inset" active={otherTerm} onClick={selectOtherTerm}>
                Otro
              </Chip>
            </div>
            {otherTerm ? (
              <div className="mt-3 flex flex-col">
                <label htmlFor={otherTermId} className={legendClass}>
                  Número de meses
                </label>
                <input
                  id={otherTermId}
                  type="number"
                  inputMode="numeric"
                  min={MIN_TERM}
                  max={MAX_TERM}
                  step={1}
                  value={
                    typeof watchedMsiMonths === "number" ? watchedMsiMonths : ""
                  }
                  onChange={(e) => onOtherTermChange(e.target.value)}
                  className={fieldInputClass}
                />
              </div>
            ) : null}
          </fieldset>
        ) : null}

        <fieldset className="flex flex-col">
          <legend className={legendClass}>Categoría</legend>
          {categories.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {categories.map((category) => (
                <Chip
                  key={category}
                  variant="inset"
                  active={watchedCategory === category}
                  onClick={() =>
                    setValue("category", category, {
                      shouldDirty: true,
                    })
                  }
                >
                  {category}
                </Chip>
              ))}
            </div>
          ) : null}
          <label htmlFor={categoryId} className={cn(legendClass, "mt-3")}>
            Nueva categoría
          </label>
          <input
            id={categoryId}
            type="text"
            placeholder="Escribe una categoría"
            maxLength={60}
            autoComplete="off"
            className={fieldInputClass}
            value={watchedCategory ?? ""}
            onChange={(e) =>
              setValue("category", e.target.value, {
                shouldDirty: true,
              })
            }
          />
        </fieldset>

        <fieldset className="flex flex-col">
          <legend className={legendClass}>{isMsi ? "Tarjeta" : "Tarjeta o cuenta"}</legend>
          {accountOptions.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {accountOptions.map((option) => (
                <Chip
                  key={option.key}
                  variant="inset"
                  active={
                    option.method === watchedMethod &&
                    (option.card
                      ? option.card.id === watchedCardId
                      : !watchedCardId)
                  }
                  onClick={() => selectAccountOption(option)}
                >
                  {option.label}
                </Chip>
              ))}
            </div>
          ) : (
            <Link
              to="/cards"
              className="flex min-h-11 items-center text-body font-semibold text-primary underline underline-offset-4"
            >
              Agregar una tarjeta de crédito en Tarjetas
            </Link>
          )}
        </fieldset>

        <label className="relative flex min-h-14 cursor-pointer items-center justify-between gap-2 border-t border-border-subtle pt-1">
          <span className="text-aux font-semibold text-muted">Fecha</span>
          <b className="text-body font-semibold">{dayCaption}</b>
          <input
            type="date"
            aria-label="Fecha del movimiento"
            value={watchedDate ?? ""}
            onChange={(e) => {
              setValue("date",e.target.value,{shouldDirty:true});
              if(isMsi)suggestFirstDate(availableCards.find(c=>c.id===watchedCardId),e.target.value);
            }}
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
          />
        </label>

        {isMsi ? (
          <details className="border-t border-border-subtle text-muted">
            <summary className="flex min-h-11 cursor-pointer items-center gap-1 text-aux font-semibold">
              Primera cuota
              <b className="ps-1 text-primary">{firstCaption}</b>
            </summary>
            <div className="flex flex-col pb-1 pt-2">
              <label htmlFor={firstDateId} className={legendClass}>
                Fecha de la primera cuota
              </label>
              <input
                id={firstDateId}
                type="date"
                value={watchedMsiStartDate ?? ""}
                onChange={(e) => {
                  manualFirstDate.current=true;
                  setValue("msiStartDate",e.target.value,{shouldDirty:true});
                }}
                className={fieldInputClass}
              />
            </div>
          </details>
        ) : null}
      </PaperCard>

      {simulation && !isEdit && watchedType !== "income" ? (
        <PurchaseSimulation
          {...simulation}
          draft={{
            type: watchedType,
            amount: watchedAmount,
            date: watchedDate,
            paymentMethod: watchedMethod,
            cardId: watchedCardId,
            msiMonths: watchedMsiMonths,
            msiStartDate: watchedMsiStartDate,
            category: watchedCategory,
            description: watchedDescription,
          }}
        />
      ) : null}

      <div className="mt-auto flex flex-col gap-2 pt-2 text-center">
        {saveError !== null ? (
          <div
            role="alert"
            className="flex flex-col items-center gap-2 rounded-md bg-danger-bg px-4 py-3 text-danger"
          >
            <p className="text-aux font-semibold">{saveError}</p>
            <button
              type="button"
              onClick={() => void submit()}
              disabled={formInvalid || isSubmitting}
              className="h-11 rounded-pill bg-button px-5 text-sm font-bold text-hero-text transition-colors duration-fast ease-out-soft hover:bg-primary-hover"
            >
              Reintentar
            </button>
          </div>
        ) : null}
        {issue !== null ? (
          <p aria-live="polite" className="text-aux text-muted">
            {issue}
          </p>
        ) : null}
        <button
          type="submit"
          disabled={formInvalid || isSubmitting}
          className={cn(
            "h-[52px] w-full rounded-full text-base font-bold transition-colors duration-fast ease-out-soft",
            formInvalid || isSubmitting
              ? "cursor-default bg-segment text-text-secondary"
              : "bg-button text-hero-text hover:bg-primary-hover active:scale-[0.98]",
          )}
        >
          {isEdit ? "Guardar cambios" : "Guardar movimiento"}
        </button>
      </div>
    </form>
  );
}

/** Visible day caption for the date rows: "Hoy, 20 de noviembre" / "20 de noviembre". */
function dateCaption(iso: string | undefined): string {
  if (!iso || iso.length < 10) return "Elegir fecha";
  try {
    const day = formatDayAndMonth(parseISO(iso));
    return iso === toIsoDateString(new Date()) ? `Hoy, ${day}` : day;
  } catch {
    return "Elegir fecha";
  }
}

function defaultsFor(tx: Transaction | undefined): TransactionFormValues {
  if (!tx) {
    return {
      type: "expense",
      amount: 0,
      description: "",
      date: toIsoDateString(new Date()),
      category: "",
      paymentMethod: "cash",
      cardId: "",
      msiMonths: undefined,
      msiStartDate: toIsoDateString(new Date()),
      incomeOccurrence: "choose",
    };
  }
  return {
    type: tx.type,
    amount: tx.amount,
    description: tx.description,
    // R-4: `tx.date` ya es "YYYY-MM-DD" (date-only). Pasamos directo.
    date: tx.date,
    category: tx.category ?? "",
    paymentMethod: tx.paymentMethod,
    cardId: "cardId" in tx ? tx.cardId ?? "" : "",
    incomeOccurrence: tx.type==="income"?(tx.incomeOccurrence===undefined?"legacy":tx.incomeOccurrence??"extra"):"choose",
    msiMonths: tx.type === "expense_msi" ? tx.msiMonths : undefined,
    msiStartDate:
      tx.type === "expense_msi"
        ? tx.msiStartDate
        : toIsoDateString(new Date()),
  };
}
