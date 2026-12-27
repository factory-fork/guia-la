import type { LocalServiceData } from "@guia-la/contracts";

// Story and test data only, never imported by the screen: the synthetic
// Cotijuba records of packages/fixtures/cotijuba/services.json, restated so
// the widget does not import another package's files. local-services.test.tsx
// checks both copies stay equal.
const field = (value: string, machineTranslated = false) => ({
  value,
  locale: "pt-BR" as const,
  fallback: false,
  machineTranslated,
});
const provenance = {
  source: "Synthetic Fixture Desk",
  source_url: "https://fixtures.example.invalid/cotijuba/services",
  license: "CC0-1.0",
};

export const SYNTHETIC_SERVICES: LocalServiceData[] = [
  {
    id: "fx-svc-001",
    slug: "condutor-a",
    category_id: "moto-taxi",
    name: field("Condutor A (fictício)"),
    summary: field("Mototáxi fictício, para testes."),
    contact: { phone: "(00) 0000-0001", email: null },
    driver: {
      vehicle: "moto",
      whatsapp: false,
      hours: {
        days: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"],
        from: "06:00",
        until: "20:00",
      },
      area: "Ilha toda",
      price_from: 10,
      payments: ["pix", "cash"],
    },
    ...provenance,
    checked_at: "2026-12-01T12:00:00.000Z",
  },
  {
    id: "fx-svc-002",
    slug: "condutora-b",
    category_id: "moto-taxi",
    name: field("Condutora B (fictícia)"),
    summary: field("Motorrete fictícia, para testes.", true),
    contact: { phone: "+55 00 00000-0002", email: null },
    driver: {
      vehicle: "motorrete",
      whatsapp: true,
      hours: { days: ["fri", "sat", "sun"], from: "07:00", until: "19:00" },
      area: "Vila e Farol",
      price_from: null,
      payments: ["cash"],
    },
    ...provenance,
    checked_at: "2026-11-20T12:00:00.000Z",
  },
  {
    id: "fx-svc-003",
    slug: "condutor-c",
    category_id: "moto-taxi",
    name: field("Condutor C (fictício, sem contato publicado)"),
    summary: field(
      "Registro fictício sem contato publicado: os botões não aparecem.",
    ),
    contact: null,
    driver: {
      vehicle: "moto",
      whatsapp: false,
      hours: null,
      area: null,
      price_from: null,
      payments: [],
    },
    ...provenance,
    checked_at: "2026-10-05T12:00:00.000Z",
  },
];
