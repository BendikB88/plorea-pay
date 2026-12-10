import LinkUnavailable from "@/app/[id]/LinkUnavailable";

/**
 * Én tilstand for utløpt, erstattet og ukjent, med vilje: API-et svarer det
 * samme for alle, så en kunde ikke kan lese av siden om lenken noen gang
 * fantes. Det kunden trenger er det samme uansett — en ny lenke.
 */
export default function NotFound() {
  return (
    <LinkUnavailable
      message="Lenken virker ikke lenger"
      body="Lenker til kundesiden varer en time, og en ny lenke erstatter den forrige. Åpne kundesiden på nytt fra der du fikk lenken."
    />
  );
}
