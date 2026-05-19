import type { ConversationStep } from '../conversation/types';
import type { Resource, BusinessConfig } from '../config/types';
import type { Booking, TimeSlot } from '../booking/types';

export interface WaInteractiveButton {
  type: 'reply';
  reply: { id: string; title: string };
}

export interface WaInteractivePayload {
  type: 'button' | 'list';
  body: { text: string };
  action:
    | { buttons: WaInteractiveButton[] }
    | { button: string; sections: Array<{ title: string; rows: Array<{ id: string; title: string; description: string }> }> };
}

export interface WaMessagePayload {
  messaging_product: 'whatsapp';
  to: string;
  type: 'text' | 'interactive';
  text?: { body: string };
  interactive?: WaInteractivePayload;
}

function formatDate(dateStr: string): string {
  return new Date(dateStr + 'T00:00:00Z').toLocaleDateString('es-AR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function buildWelcomeMenu(to: string, businessName: string): WaMessagePayload {
  return {
    messaging_product: 'whatsapp',
    to,
    type: 'interactive',
    interactive: {
      type: 'button',
      body: { text: `¡Hola! Bienvenido/a a ${businessName}. ¿Qué querés hacer?` },
      action: {
        buttons: [
          { type: 'reply', reply: { id: 'book', title: 'Reservar' } },
          { type: 'reply', reply: { id: 'my_bookings', title: 'Ver mis reservas' } },
          { type: 'reply', reply: { id: 'help', title: 'Ayuda' } },
        ],
      },
    },
  };
}

export function buildResourceList(to: string, resources: Resource[]): WaMessagePayload {
  return {
    messaging_product: 'whatsapp',
    to,
    type: 'interactive',
    interactive: {
      type: 'list',
      body: { text: 'Elegí una cancha para reservar:' },
      action: {
        button: 'Ver canchas',
        sections: [
          {
            title: 'Canchas disponibles',
            rows: resources.map((r) => ({ id: r.id, title: r.name, description: r.type })),
          },
        ],
      },
    },
  };
}

export function buildTimeSlotList(to: string, slots: TimeSlot[], date: string): WaMessagePayload {
  return {
    messaging_product: 'whatsapp',
    to,
    type: 'interactive',
    interactive: {
      type: 'list',
      body: { text: `Horarios disponibles para el ${date}:` },
      action: {
        button: 'Ver horarios',
        sections: [
          {
            title: 'Turnos disponibles',
            rows: slots.map((s) => ({ id: s.id, title: s.label, description: '' })),
          },
        ],
      },
    },
  };
}

export function buildConfirmationMessage(to: string, booking: Booking, config: BusinessConfig): WaMessagePayload {
  const resource = config.resources.find((r: Resource) => r.id === booking.resource_id);
  const resourceName = resource?.name ?? booking.resource_id;
  const dateFormatted = formatDate(booking.date);
  const shortId = booking.id.slice(0, 8).toUpperCase();
  return buildTextMessage(
    to,
    `✅ ¡Tu reserva está confirmada!\n\n` +
      `📍 Negocio: ${config.business.name}\n` +
      `🎾 Recurso: ${resourceName}\n` +
      `📅 Fecha: ${dateFormatted}\n` +
      `🕐 Horario: ${booking.time_slot}\n` +
      `🔑 ID: ${shortId}\n\n` +
      `¡Te esperamos!`
  );
}

export function buildExpiryMessage(to: string, booking: Booking, config: BusinessConfig): WaMessagePayload {
  const resource = config.resources.find((r: Resource) => r.id === booking.resource_id);
  const resourceName = resource?.name ?? booking.resource_id;
  const dateFormatted = formatDate(booking.date);
  const body =
    config.messages.expiry ||
    `⏰ Tu reserva de ${resourceName} para el ${dateFormatted} a las ${booking.time_slot} expiró por falta de pago.\n\nEscribí *hola* para hacer una nueva reserva.`;
  return buildTextMessage(to, body);
}

export function buildReminderMessage(to: string, booking: Booking, config: BusinessConfig): WaMessagePayload {
  const resource = config.resources.find((r: Resource) => r.id === booking.resource_id);
  const resourceName = resource?.name ?? booking.resource_id;
  const dateFormatted = formatDate(booking.date);
  const shortId = booking.id.slice(0, 8).toUpperCase();
  const template = config.messages.reminder;
  const body = template
    ? template
        .replace('{recurso}', resourceName)
        .replace('{fecha}', dateFormatted)
        .replace('{horario}', booking.time_slot)
        .replace('{id}', shortId)
    : `🎾 Recordatorio: mañana tenés turno en ${resourceName} a las ${booking.time_slot}. ¡Te esperamos!`;
  return buildTextMessage(to, body);
}

export function buildPaymentLinkMessage(to: string, initPoint: string): WaMessagePayload {
  return buildTextMessage(
    to,
    `💳 Para confirmar tu reserva completá el pago:\n\n${initPoint}\n\n⏰ El link expira junto con tu reserva. Pagá antes de que venza.`
  );
}

export function buildPaymentErrorMessage(to: string): WaMessagePayload {
  return buildTextMessage(
    to,
    '⚠️ Hubo un problema al generar el link de pago. Por favor escribí *reiniciar* e intentá nuevamente en unos minutos.'
  );
}

export function buildLatePaymentMessage(to: string): WaMessagePayload {
  return buildTextMessage(
    to,
    '⏰ El pago fue recibido pero la reserva ya había expirado. El monto será reembolsado según las políticas del club.\n\nPodés hacer una nueva reserva escribiendo *hola*.'
  );
}

export function buildTextMessage(to: string, body: string): WaMessagePayload {
  return { messaging_product: 'whatsapp', to, type: 'text', text: { body } };
}

export const FALLBACK_MESSAGES: Record<ConversationStep, string> = {
  WELCOME: '¿Qué querés hacer?',
  MAIN_MENU: 'No entendí tu mensaje. ¿Qué querés hacer?',
  SELECT_RESOURCE: 'Por favor elegí una cancha de la lista enviada.',
  SELECT_DATE: 'Por favor enviame la fecha en formato DD/MM (ej: 15/06).',
  SELECT_TIME: 'Por favor elegí un horario de la lista enviada.',
  AWAITING_PAYMENT:
    "El pago está pendiente. Completá el pago para confirmar tu reserva o escribí 'cancelar' para volver al inicio.",
  BOOKING_CONFIRMED: "Tu reserva ya está confirmada. Escribí 'reiniciar' si querés hacer otra reserva.",
  MY_BOOKINGS: 'Por favor enviame el número de la reserva que querés gestionar (ej: 1).',
  SELECT_BOOKING_ACTION: 'Por favor elegí una acción usando los botones enviados.',
  RESCHEDULING_DATE: 'Por favor enviame la nueva fecha en formato DD/MM (ej: 20/07).',
  RESCHEDULING_SLOT: 'Por favor elegí un horario de la lista enviada.',
  ERROR: "Ocurrió un problema. Por favor escribí 'reiniciar' para volver al inicio.",
};

export function buildFallbackMessage(to: string, step: ConversationStep): WaMessagePayload {
  return buildTextMessage(to, FALLBACK_MESSAGES[step]);
}

export function buildInvalidDateMessage(to: string): WaMessagePayload {
  return buildTextMessage(
    to,
    '📅 La fecha ingresada no es válida o es anterior a hoy. Por favor enviame una fecha futura en formato DD/MM (ej: 15/06).'
  );
}

export function buildNoAvailabilityMessage(to: string, date: string): WaMessagePayload {
  return buildTextMessage(to, `😕 No hay turnos disponibles para el ${date}. ¿Querés probar con otra fecha?`);
}

export function buildSlotUnavailableMessage(to: string): WaMessagePayload {
  return buildTextMessage(to, '⚠️ Ese horario ya fue reservado. Por favor elegí otro turno de la lista.');
}

export function buildPendingBookingReminderMessage(to: string, booking: Booking): WaMessagePayload {
  return buildTextMessage(
    to,
    `⏳ Ya tenés una reserva pendiente de pago:\n` +
      `📅 ${booking.date}  🕐 ${booking.time_slot}\n\n` +
      `Completá el pago para confirmarla o escribí *cancelar* para volver al inicio.`
  );
}

export function buildBookingsListMessage(to: string, bookings: Booking[], config: BusinessConfig): WaMessagePayload {
  const lines = bookings.map((b, i) => {
    const resource = config.resources.find((r: Resource) => r.id === b.resource_id);
    const resourceName = resource?.name ?? b.resource_id;
    const dateFormatted = formatDate(b.date);
    const shortId = b.id.slice(0, 8).toUpperCase();
    return `${i + 1}. *${resourceName}*\n📅 ${dateFormatted}  🕐 ${b.time_slot}\nID: ${shortId}`;
  });
  return buildTextMessage(to, `🎾 *Tus reservas confirmadas:*\n\n${lines.join('\n\n')}`);
}

export function buildNoBookingsMessage(to: string): WaMessagePayload {
  return buildTextMessage(
    to,
    '😊 No tenés reservas confirmadas por el momento. ¿Querés hacer una nueva reserva?'
  );
}

export function buildBookingCancelledMessage(to: string, booking: Booking, config: BusinessConfig): WaMessagePayload {
  const resource = config.resources.find((r: Resource) => r.id === booking.resource_id);
  const resourceName = resource?.name ?? booking.resource_id;
  return buildTextMessage(
    to,
    `✅ Tu reserva para *${resourceName}* el ${formatDate(booking.date)} a las ${booking.time_slot} ha sido cancelada.`
  );
}

export function buildCancelForbiddenMessage(to: string): WaMessagePayload {
  return buildTextMessage(to, '⚠️ No podés cancelar esa reserva. ¿Querés hacer otra cosa?');
}

export function buildBookingActionMenu(to: string, booking: Booking, config: BusinessConfig): WaMessagePayload {
  const resource = config.resources.find((r: Resource) => r.id === booking.resource_id);
  const resourceName = resource?.name ?? booking.resource_id;
  const dateFormatted = formatDate(booking.date);
  return {
    messaging_product: 'whatsapp',
    to,
    type: 'interactive',
    interactive: {
      type: 'button',
      body: { text: `¿Qué querés hacer con la reserva de *${resourceName}* del ${dateFormatted} a las ${booking.time_slot}?` },
      action: {
        buttons: [
          { type: 'reply', reply: { id: 'cancel_booking', title: 'Cancelar' } },
          { type: 'reply', reply: { id: 'reschedule_booking', title: 'Reprogramar' } },
          { type: 'reply', reply: { id: 'back_to_menu', title: 'Volver' } },
        ],
      },
    },
  };
}

export function buildReschedulingStartMessage(to: string): WaMessagePayload {
  return buildTextMessage(
    to,
    '📅 Vamos a reprogramar tu reserva. ¿Qué fecha preferís? (Formato DD/MM, ej: 20/07)'
  );
}

export const FALLBACK_MESSAGES_EXTRA: Partial<Record<string, string>> = {
  MY_BOOKINGS: 'Por favor elegí una reserva de la lista.',
  SELECT_BOOKING_ACTION: 'Por favor elegí una acción: Cancelar, Reprogramar o Volver.',
  RESCHEDULING_DATE: 'Por favor enviame la fecha en formato DD/MM (ej: 15/06).',
  RESCHEDULING_SLOT: 'Por favor elegí un horario de la lista enviada.',
};
