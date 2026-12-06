/**
 * CardFormSheet — control-ingresos (Tarjetas · Mis finanzas)
 *
 * Alta y edición de tarjetas. Valida el tope personal y, para crédito,
 * límite bancario, día de corte y día de pago. Devuelve un `CardInput` al
 * padre para que éste persista.
 */
import { useState } from "react";
import { useForm, useController } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Sheet } from "@/components/ui/design";
import { Button } from "@/components/ui/Button";
import { formatExactAmount, parseExactAmount } from "@/lib/money/parseExactAmount";
import { Select } from "@/components/ui/Select";
import { Input } from "@/components/ui/Input";
import { MiniCard } from "../MiniCard";
import { CARD_SKINS, CARD_SKIN_LABELS } from "@/lib/cards/skin";
import type { Card, CardInput } from "@/db/schemas";

export interface CardFormSheetProps {
  /** undefined = tarjeta nueva. */
  card?: Card;
  /** Nombres ya usados por otras tarjetas (para validar unicidad). */
  existingNames: string[];
  currency?: string;
  onClose: () => void;
  onSubmit: (input: CardInput) => void | Promise<void>;
}

const MIN_LIMIT_CENTS = 1;
const MAX_LIMIT_CENTS = 99_999_999_999;

function normalizeName(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
}

const cardFormFields = z.object({
  bank: z
    .string()
    .min(1, "Ingresa el nombre de la tarjeta")
    .max(60, "Máximo 60 caracteres"),
  holderName: z
    .string()
    .min(1, "Ingresa el titular")
    .max(80, "Máximo 80 caracteres"),
  cardType: z.enum(["credit", "debit"]),
  monthlySpendingLimit: z.string().refine(
    (value) => !value.trim() || parseExactAmount(value) !== undefined,
    "Ingresa un importe no negativo con hasta dos decimales",
  ),
  creditLimit: z.string(),
  cutDay: z.number(),
  paymentDay: z.string(),
  skin: z.enum(CARD_SKINS),
});

function cardFormSchema(legacy: boolean) {
  return cardFormFields.superRefine((values, ctx) => {
    if (values.cardType !== "credit") return;
    if (values.creditLimit.trim()) {
      const limit = parseExactAmount(values.creditLimit);
      if (limit === undefined)
        ctx.addIssue({ code: "custom", path: ["creditLimit"], message: "Ingresa un importe no negativo con hasta dos decimales" });
      else if (limit < MIN_LIMIT_CENTS)
        ctx.addIssue({ code: "custom", path: ["creditLimit"], message: "El límite mínimo es $0.01" });
      else if (limit > MAX_LIMIT_CENTS)
        ctx.addIssue({ code: "custom", path: ["creditLimit"], message: "El límite máximo es $999,999,999.99" });
    }
    if (!Number.isInteger(values.cutDay))
      ctx.addIssue({ code: "custom", path: ["cutDay"], message: "Ingresa un día de corte entero" });
    if (values.cutDay < 1 || values.cutDay > 31)
      ctx.addIssue({ code: "custom", path: ["cutDay"], message: values.cutDay < 1 ? "El día de corte mínimo es 1" : "El día de corte máximo es 31" });
    if (!values.paymentDay && legacy) return;
    const paymentDay = Number(values.paymentDay);
    if (!Number.isInteger(paymentDay) || paymentDay < 1 || paymentDay > 31)
      ctx.addIssue({ code: "custom", path: ["paymentDay"], message: "Ingresa un día de pago del 1 al 31" });
  });
}

type CardFormValues = z.infer<typeof cardFormFields>;

function cardToFormValues(card: Card | undefined): CardFormValues {
  if (!card) {
    return {
      bank: "",
      holderName: "",
      cardType: "credit",
      monthlySpendingLimit: "",
      creditLimit: "",
      cutDay: 1,
      paymentDay: "",
      skin: "ink",
    };
  }
  return {
    bank: card.bank,
    holderName: card.holderName,
    cardType: card.cardType,
    monthlySpendingLimit: card.monthlySpendingLimit === undefined ? "" : formatExactAmount(card.monthlySpendingLimit),
    creditLimit: card.creditLimit === undefined ? "" : formatExactAmount(card.creditLimit),
    cutDay: card.cutDay ?? 1,
    paymentDay: card.paymentDay === undefined ? "" : String(card.paymentDay),
    skin: card.skin ?? "ink",
  };
}

export function CardFormSheet({
  card,
  existingNames,
  currency = "MXN",
  onClose,
  onSubmit,
}: CardFormSheetProps): React.JSX.Element {
  const isEdit = !!card;
  const legacy = card?.cardType === "credit" && card.paymentDay === undefined && card.daysToPayAfterCut !== undefined;
  const [submitting, setSubmitting] = useState(false);

  const {
    register,
    handleSubmit,
    control,
    setError,
    watch,
    formState: { errors },
  } = useForm<CardFormValues>({
    resolver: zodResolver(cardFormSchema(legacy)),
    defaultValues: cardToFormValues(card),
  });

  const isCredit = watch("cardType") === "credit";

  const skinController = useController({
    name: "skin",
    control,
  });

  function isDuplicateName(name: string): boolean {
    const editingName = card ? normalizeName(card.bank) : "";
    const normalized = normalizeName(name);
    return existingNames.some((existing) => {
      if (normalizeName(existing) === editingName) return false;
      return normalizeName(existing) === normalized;
    });
  }

  async function handleFormSubmit(values: CardFormValues): Promise<void> {
    if (submitting) return;
    if (isDuplicateName(values.bank)) {
      setError("bank", { message: "Ya existe una tarjeta con este nombre" });
      return;
    }
    setSubmitting(true);
    try {
      const input: CardInput = {
        cardType: values.cardType,
        bank: values.bank.trim(),
        holderName: values.holderName.trim(),
        monthlySpendingLimit: parseExactAmount(values.monthlySpendingLimit),
        creditLimit: values.cardType === "credit" ? parseExactAmount(values.creditLimit) : undefined,
        cutDay: values.cardType === "credit" ? values.cutDay : undefined,
        paymentDay: values.cardType === "credit" && values.paymentDay ? Number(values.paymentDay) : undefined,
        daysToPayAfterCut: values.cardType === "credit" && !values.paymentDay ? card?.daysToPayAfterCut : undefined,
        skin: values.skin,
        priority: card?.priority ?? 0,
        archived: card?.archived ?? false,
      };
      await onSubmit(input);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title={isEdit ? "Editar tarjeta" : "Nueva tarjeta"}
    >
      <form
        onSubmit={handleSubmit(handleFormSubmit)}
        className="flex flex-col gap-4"
        noValidate
      >
        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="card-name"
            className="text-sm font-semibold text-ink"
          >
            Nombre de la tarjeta
          </label>
          <Input
            id="card-name"
            autoComplete="off"
            invalid={!!errors.bank}
            aria-invalid={!!errors.bank}
            {...register("bank")}
          />
          {errors.bank ? (
            <p role="alert" className="text-xs text-danger">
              {errors.bank.message}
            </p>
          ) : null}
        </div>

        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="card-holder"
            className="text-sm font-semibold text-ink"
          >
            Titular
          </label>
          <Input
            id="card-holder"
            autoComplete="off"
            invalid={!!errors.holderName}
            aria-invalid={!!errors.holderName}
            {...register("holderName")}
          />
          {errors.holderName ? (
            <p role="alert" className="text-xs text-danger">
              {errors.holderName.message}
            </p>
          ) : null}
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="card-type" className="text-sm font-semibold text-ink">Tipo de tarjeta</label>
          <Select
            id="card-type"
            disabled={isEdit}
            options={[{ value: "credit", label: "Crédito" }, { value: "debit", label: "Débito" }]}
            {...register("cardType")}
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="card-budget" className="text-sm font-semibold text-ink">Tope de gastos mensual</label>
          <Input
            id="card-budget"
            inputMode="decimal"
            leftAddon={<span className="text-xs uppercase">{currency}</span>}
            invalid={!!errors.monthlySpendingLimit}
            aria-describedby="card-budget-help"
            {...register("monthlySpendingLimit")}
          />
          <p id="card-budget-help" className="text-xs text-muted">Es independiente de tu límite de crédito. Déjalo vacío si no quieres fijarlo.</p>
          {errors.monthlySpendingLimit ? <p role="alert" className="text-xs text-danger">{errors.monthlySpendingLimit.message}</p> : null}
        </div>

        {isCredit ? (
          <>
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="card-limit"
                className="text-sm font-semibold text-ink"
              >
                Límite de crédito en {currency}
              </label>
              <Input
                id="card-limit"
                inputMode="decimal"
                leftAddon={<span className="text-xs uppercase">{currency}</span>}
                invalid={!!errors.creditLimit}
                aria-invalid={!!errors.creditLimit}
                placeholder="Opcional"
                {...register("creditLimit")}
              />
              {errors.creditLimit ? (
                <p role="alert" className="text-xs text-danger">
                  {errors.creditLimit.message}
                </p>
              ) : null}
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="card-cut"
                  className="text-sm font-semibold text-ink"
                >
                  Día de corte
                </label>
                <Input
                  id="card-cut"
                  type="number"
                  min={1}
                  max={31}
                  inputMode="numeric"
                  invalid={!!errors.cutDay}
                  aria-invalid={!!errors.cutDay}
                  {...register("cutDay", { setValueAs: Number })}
                />
                {errors.cutDay ? (
                  <p role="alert" className="text-xs text-danger">
                    {errors.cutDay.message}
                  </p>
                ) : null}
              </div>

              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="card-payment-day"
                  className="text-sm font-semibold text-ink"
                >
                  Día de pago
                </label>
                <Input
                  id="card-payment-day"
                  type="number"
                  min={1}
                  max={31}
                  inputMode="numeric"
                  invalid={!!errors.paymentDay}
                  aria-invalid={!!errors.paymentDay}
                  aria-describedby="card-payment-help"
                  {...register("paymentDay")}
                />
                {errors.paymentDay ? (
                  <p role="alert" className="text-xs text-danger">
                    {errors.paymentDay.message}
                  </p>
                ) : null}
              </div>
            </div>

            <p id="card-payment-help" className="text-xs text-muted">
              {legacy
                ? "Si dejas el día de pago vacío, esta tarjeta conserva su cálculo anterior. Escribe el día que indica tu banco si quieres actualizarlo."
                : "Escribe el día que indica tu banco. Si no existe en un mes, se usa el último día de ese mes."}
            </p>

          </>
        ) : null}

        <fieldset className="flex flex-col gap-2 border-0 p-0">
          <legend className="text-sm font-semibold text-ink">
            Color de la tarjeta
          </legend>
          <div className="flex flex-wrap gap-2">
            {CARD_SKINS.map((skin) => {
              const selected = skinController.field.value === skin;
              return (
                <label
                  key={skin}
                  htmlFor={`skin-${skin}`}
                  className={`inline-flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 transition-colors duration-fast ${
                    selected
                      ? "border-primary bg-selected text-primary"
                      : "border-border-subtle bg-surface text-ink hover:bg-day"
                  }`}
                >
                  <input
                    id={`skin-${skin}`}
                    type="radio"
                    name="skin"
                    value={skin}
                    checked={selected}
                    onChange={() => skinController.field.onChange(skin)}
                    className="sr-only"
                  />
                  <MiniCard
                    card={{
                      id: "preview",
                      bank: "",
                      holderName: "",
                      cardType: "credit",
                      skin,
                      priority: 0,
                      archived: false,
                      createdAt: "",
                      updatedAt: "",
                    }}
                  />
                  <span className="text-sm font-semibold">
                    {CARD_SKIN_LABELS[skin]}
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>

        <div className="pt-2">
          <Button
            type="submit"
            variant="primary"
            className="min-h-[52px] w-full"
            loading={submitting}
            disabled={submitting}
          >
            {isEdit ? "Guardar cambios" : "Agregar tarjeta"}
          </Button>
        </div>
      </form>
    </Sheet>
  );
}
