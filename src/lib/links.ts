import { toast } from "sonner";

export function registrationLink(token: string) {
  return `${window.location.origin}/register/${token}`;
}

export async function copyLink(token: string) {
  try {
    await navigator.clipboard.writeText(registrationLink(token));
    toast.success("Registration link copied");
  } catch {
    toast.message("Copy this link", { description: registrationLink(token) });
  }
}
