// AUTOMATICALLY GENERATED TYPES - DO NOT EDIT

export type LookupValue = { key: string; label: string };
export type GeoLocation = { lat: number; long: number; info?: string };

export type AttachmentType = 'file' | 'note' | 'url' | 'json';
export interface Attachment {
  id: string;
  type: AttachmentType;
  label: string | null;
  value: string | null;
  active: boolean;
  createdat?: string | null;
  updatedat?: string | null;
}

export interface AttachmentInput {
  type: AttachmentType;
  label?: string;
  value: string;
  active?: boolean;
}

export interface Buchungen {
  record_id: string;
  createdat: string;
  updatedat: string | null;
  fields: {
    kunde?: string; // applookup -> URL zu 'Kunden' Record
    veranstaltungstitel?: string;
    veranstaltungsart?: LookupValue;
    beginn?: string; // Format: YYYY-MM-DD oder ISO String
    ende?: string; // Format: YYYY-MM-DD oder ISO String
    gaestezahl?: number;
    status?: LookupValue;
    besondere_wuensche?: string;
    interne_anmerkungen?: string;
    angebotsdokument?: string;
  };
}

export interface Kunden {
  record_id: string;
  createdat: string;
  updatedat: string | null;
  fields: {
    vorname?: string;
    nachname?: string;
    unternehmen?: string;
    email?: string;
    telefon?: string;
    strasse?: string;
    hausnummer?: string;
    postleitzahl?: string;
    ort?: string;
  };
}

export const APP_IDS = {
  BUCHUNGEN: '6a281d230aab29a5125da85c',
  KUNDEN: '6a281d1f9257cd0c1a7ef88e',
} as const;


export const LOOKUP_OPTIONS: Record<string, Record<string, {key: string, label: string}[]>> = {
  'buchungen': {
    veranstaltungsart: [{ key: "hochzeit", label: "Hochzeit" }, { key: "tagung", label: "Tagung" }, { key: "firmenfeier", label: "Firmenfeier" }, { key: "sonstige", label: "Sonstige" }],
    status: [{ key: "anfrage", label: "Anfrage" }, { key: "bestaetigt", label: "Bestätigt" }, { key: "durchgefuehrt", label: "Durchgeführt" }, { key: "storniert", label: "Storniert" }],
  },
};

export const FIELD_TYPES: Record<string, Record<string, string>> = {
  'buchungen': {
    'kunde': 'applookup/select',
    'veranstaltungstitel': 'string/text',
    'veranstaltungsart': 'lookup/select',
    'beginn': 'date/datetimeminute',
    'ende': 'date/datetimeminute',
    'gaestezahl': 'number',
    'status': 'lookup/select',
    'besondere_wuensche': 'string/textarea',
    'interne_anmerkungen': 'string/textarea',
    'angebotsdokument': 'file',
  },
  'kunden': {
    'vorname': 'string/text',
    'nachname': 'string/text',
    'unternehmen': 'string/text',
    'email': 'string/email',
    'telefon': 'string/tel',
    'strasse': 'string/text',
    'hausnummer': 'string/text',
    'postleitzahl': 'string/text',
    'ort': 'string/text',
  },
};

type StripLookup<T> = {
  [K in keyof T]: T[K] extends LookupValue | undefined ? string | LookupValue | undefined
    : T[K] extends LookupValue[] | undefined ? string[] | LookupValue[] | undefined
    : T[K];
};

// Helper Types for creating new records (lookup fields as plain strings for API)
export type CreateBuchungen = StripLookup<Buchungen['fields']>;
export type CreateKunden = StripLookup<Kunden['fields']>;