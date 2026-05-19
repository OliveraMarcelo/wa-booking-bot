export type BusinessInfo = {
  name: string;
  whatsappNumber: string;
};

export type Resource = {
  id: string;
  name: string;
  type: string;
};

export type DaySchedule = {
  open: string;
  close: string;
  slotDurationMinutes: number;
};

export type Messages = {
  welcome: string;
  menu: string;
  confirmation: string;
  expiry: string;
  reminder: string;
};

export type BusinessConfig = {
  business: BusinessInfo;
  resources: Resource[];
  schedule: Record<string, DaySchedule>;
  pricing: Record<string, number>;
  ttlMinutes: number;
  messages: Messages;
};
