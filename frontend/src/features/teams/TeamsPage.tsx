import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Trash2, UserPlus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useI18n } from "@/shared/i18n";
import { addMember, fetchMe, fetchTeam, removeMember, supportErrorText } from "@/shared/utils/report-requests";

// Who may sign in (for-agents/prd-hosting-auth.md). Everyone sees the list; only the superadmin changes it.
// No `me` means loopback dev without login, where the server treats the developer as the admin.
export function TeamsPage() {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const { data: me } = useQuery({ queryKey: ["me"], queryFn: () => fetchMe(), staleTime: Infinity });
  const { data: team, error: loadError } = useQuery({ queryKey: ["team"], queryFn: () => fetchTeam() });
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const canEdit = me === null || me?.superadmin === true;
  const reason = (e: unknown) => supportErrorText(e, { invalid: "", tooLarge: t("state.error"), expired: t("auth.expired"), generic: t("state.error") }).trim();

  async function change(action: () => Promise<void>) {
    setBusy(true); setError(null);
    try {
      await action();
      await queryClient.invalidateQueries({ queryKey: ["team"] });
      return true;
    } catch (e) {
      setError(reason(e));
      return false;
    } finally {
      setBusy(false);
    }
  }

  const people = team ? [...(team.superadmin ? [team.superadmin] : []), ...team.members.filter((m) => m !== team.superadmin)] : [];

  return (
    <div className="max-w-2xl space-y-5">
      <div>
        <p className="text-xl font-medium">{team ? t("teams.count", { n: people.length }) : t("state.loading")}</p>
        <p className="mt-1 text-sm text-muted-foreground">{t("teams.lead")}</p>
      </div>
      <div className="overflow-hidden rounded-lg border bg-card">
        {/* undefined: still asking who this is; showing either branch would flash. */}
        {me === undefined ? null : canEdit ? (
          <form
            className="flex flex-col gap-2 border-b bg-muted/50 p-3 sm:flex-row"
            onSubmit={async (e) => {
              e.preventDefault();
              if (await change(() => addMember(email))) setEmail("");
            }}
          >
            <label htmlFor="member-email" className="sr-only">{t("teams.email")}</label>
            <Input id="member-email" type="email" required maxLength={254} placeholder={t("teams.email")} value={email} onChange={(e) => setEmail(e.target.value)} className="h-10 bg-background" />
            <Button type="submit" className="h-10" disabled={busy || !email.trim()}>
              <UserPlus aria-hidden /> {t("teams.add")}
            </Button>
          </form>
        ) : (
          <p className="border-b px-4 py-3 text-sm text-muted-foreground">{t("teams.readOnly")}</p>
        )}
        {(error || loadError) && <p role="alert" className="border-b px-4 py-3 text-sm text-destructive">{error ?? reason(loadError)}</p>}
        {team && people.length === 0 ? <p className="px-4 py-3 text-sm text-muted-foreground">{t("teams.empty")}</p> : (
          <Table>
            <TableHeader><TableRow>
              <TableHead className="w-10"><span className="sr-only">#</span></TableHead>
              <TableHead>{t("teams.email")}</TableHead>
              <TableHead>{t("teams.role")}</TableHead>
              <TableHead className="w-12"><span className="sr-only">{t("teams.remove")}</span></TableHead>
            </TableRow></TableHeader>
            <TableBody>{people.map((member, i) => (
              <TableRow key={member}>
                <TableCell className="text-xs tabular-nums text-muted-foreground">{i + 1}</TableCell>
                <TableCell className="max-w-0 w-full truncate">{member}</TableCell>
                <TableCell>{member === team?.superadmin ? <Badge variant="secondary">{t("teams.admin")}</Badge> : <span className="text-muted-foreground">{t("teams.member")}</span>}</TableCell>
                <TableCell className="py-1 text-right">
                  {member !== team?.superadmin && canEdit && (
                    <Button variant="ghost" size="icon" className="size-9 text-muted-foreground hover:text-destructive" disabled={busy} aria-label={`${t("teams.remove")} ${member}`} onClick={() => change(() => removeMember(member))}>
                      <Trash2 aria-hidden />
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            ))}</TableBody>
          </Table>
        )}
      </div>
    </div>
  );
}
