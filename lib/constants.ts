export const STAGES = [
  "Planning and Consent",
  "Site Preparation",
  "Foundation",
  "Framing",
  "Roofing",
  "Plumbing and Electrical",
  "Interior and Exterior",
  "Finishing",
  "Completed",
] as const;

export const CATEGORIES = [
  "Building Materials",
  "Timber",
  "Concrete",
  "Plumbing",
  "Electrical",
  "Labour",
  "Subcontractors",
  "Engineering Services",
  "Professional Services",
  "Accounting Services",
  "Equipment Rental",
  "Transport",
  "Software Subscriptions",
  "Council Fees",
  "Other Expenses",
] as const;

export type Category = (typeof CATEGORIES)[number];

export const PROJECT_STATUSES = [
  { value: "planning", label: "Planning" },
  { value: "in_progress", label: "In progress" },
  { value: "on_hold", label: "On hold" },
  { value: "delayed", label: "Delayed" },
  { value: "completed", label: "Completed" },
] as const;

export const PAYMENT_STATUS_LABEL: Record<string, string> = {
  unpaid: "Unpaid",
  partially_paid: "Partially paid",
  paid: "Paid",
  overdue: "Overdue",
};

export const PAYMENT_METHODS = ["Bank transfer", "Credit card", "Debit card", "Cash", "Cheque", "Other"];

export const DOC_TYPE_LABEL: Record<string, string> = {
  council_rfi: "Council RFI",
  council_letter: "Council letter",
  building_consent: "Building consent",
  variation: "Variation",
  site_instruction: "Site instruction",
  engineer_letter: "Engineer letter",
  inspection_report: "Inspection report",
  quote: "Quote",
  contract: "Contract",
  drawing: "Drawing / plan",
  producer_statement: "Producer statement",
  invoice: "Invoice",
  email_or_letter: "Letter / email",
  other: "Other document",
};
