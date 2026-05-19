export interface WaTextMessage {
  from: string;
  id: string;
  type: 'text';
  text: { body: string };
}

export interface WaInteractiveMessage {
  from: string;
  id: string;
  type: 'interactive';
  interactive: {
    type: 'button_reply' | 'list_reply';
    button_reply?: { id: string; title: string };
    list_reply?: { id: string; title: string };
  };
}

export type WaMessage = WaTextMessage | WaInteractiveMessage;

export interface WaWebhookPayload {
  entry: Array<{
    changes: Array<{
      value: {
        messages?: WaMessage[];
        statuses?: unknown[];
      };
    }>;
  }>;
}
