import { run } from "./exec.ts";

const POWERSHELL_APP_ID = "{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe";

/** Собирает текст toast: фаза, причина остановки и путь к summary. */
export function runFinishedNotice(opts: { phase: string; stopReason: string; summaryPath: string }): { title: string; body: string } {
  return {
    title: `Ralph: фаза ${opts.phase} остановилась`,
    body: `${opts.stopReason}. ${opts.summaryPath}`,
  };
}

function toastScript(): string {
  return [
    "[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] > $null",
    "$template = [Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent([Windows.UI.Notifications.ToastTemplateType]::ToastText02)",
    "$text = $template.GetElementsByTagName('text')",
    "$text.Item(0).AppendChild($template.CreateTextNode($env:RALPH_NOTIFY_TITLE)) > $null",
    "$text.Item(1).AppendChild($template.CreateTextNode($env:RALPH_NOTIFY_BODY)) > $null",
    "$toast = [Windows.UI.Notifications.ToastNotification]::new($template)",
    `[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('${POWERSHELL_APP_ID}').Show($toast)`,
  ].join("; ");
}

/** Показывает Windows toast, когда цикл закончил работу. На других ОС и при RALPH_NOTIFY=0 ничего не делает. */
export async function notifyRunFinished(opts: { phase: string; stopReason: string; summaryPath: string }): Promise<void> {
  if (process.env.RALPH_NOTIFY === "0" || process.platform !== "win32") return;
  const notice = runFinishedNotice(opts);
  const result = await run("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", toastScript()], {
    env: { ...process.env, RALPH_NOTIFY_TITLE: notice.title, RALPH_NOTIFY_BODY: notice.body },
    log: false,
  });
  if (result.code !== 0) {
    throw new Error(result.stderr || result.stdout || "windows toast failed");
  }
}
