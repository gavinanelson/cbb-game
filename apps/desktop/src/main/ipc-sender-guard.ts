import { isTrustedRendererUrl } from "../shared/ipc-policy.js";

type RendererFrame = {
  readonly url: string;
};

type IpcSenderEvent = {
  readonly senderFrame: RendererFrame | null;
  readonly sender: {
    readonly mainFrame: RendererFrame | null;
  };
};

export function isTrustedIpcSender(
  event: IpcSenderEvent,
  packagedRendererUrl: string,
  developmentUrl?: string
): boolean {
  const frame = event.senderFrame;
  return (
    frame !== null &&
    frame === event.sender.mainFrame &&
    isTrustedRendererUrl(frame.url, packagedRendererUrl, developmentUrl)
  );
}
