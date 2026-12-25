/** A number or address in one form, to compare a sender with the saved reporters */
export const contactKey = (contact: string) => (contact.includes("@") ? contact.trim().toLowerCase() : contact.replace(/\D/g, ""));
