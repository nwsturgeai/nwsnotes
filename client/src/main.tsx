import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { config as fontAwesomeConfig } from "@fortawesome/fontawesome-svg-core";
import "@fortawesome/fontawesome-svg-core/styles.css";
// The app's font, shipped with it: every weight, upright only (italic is the upright letters slanted).
import "@fontsource-variable/atkinson-hyperlegible-next/wght.css";
// The app's shared styles, before the components': each component imports its own stylesheet, and a rule there
// wins over an equally specific one here (see "Stylesheets" in README.md).
import "./styles.css";
import "./buttons.css";
import "./menus.css";
import "./noteStates.css";
import "./settingsPages.css";
import "./dialogs.css";
import "./loginPages.css";
import "./errorPages.css";
import { App } from "./App";
import { initAppUpdates } from "./appUpdate";
import { RenderErrorBoundary } from "./RenderErrorBoundary";
import { captureShare } from "./shareTarget";
import { CONFIRM_EMAIL_PATH, FORGOT_PASSWORD_PATH, JOIN_PATH, LOGIN_LINK_PATH, RESET_PASSWORD_PATH, SHARE_INVITE_PATH } from "@nwsnotes/shared";
import { ConfirmEmailPage } from "./ConfirmEmailPage";
import { ForgotPasswordPage } from "./ForgotPasswordPage";
import { JoinPage } from "./JoinPage";
import { LoginLinkPage } from "./LoginLinkPage";
import { ResetPasswordPage } from "./ResetPasswordPage";
import { ShareInvitePage } from "./ShareInvitePage";
import { SIGN_UP_PATH, SignUpPage } from "./SignUpPage";
import { applyZoom, storedZoom } from "./stylusMode";

// Font Awesome's styles are bundled (imported above) rather than added to the page at run time.
fontAwesomeConfig.autoAddCss = false;

// The Zoom setting, before anything is drawn (the app keeps it up to date from then on).
applyZoom(storedZoom());
initAppUpdates();
// Text shared from another app (the Android share sheet) arrives at /share: kept, and the address made "/".
captureShare();

/** The public pages that stand alone: they need no login, notes or offline copy. */
function PublicOrApp() {
  switch (window.location.pathname) {
    case SIGN_UP_PATH:
      return <SignUpPage />;
    case FORGOT_PASSWORD_PATH:
      return <ForgotPasswordPage />;
    case RESET_PASSWORD_PATH:
      return <ResetPasswordPage />;
    case LOGIN_LINK_PATH:
      return <LoginLinkPage />;
    case JOIN_PATH:
      return <JoinPage />;
    case CONFIRM_EMAIL_PATH:
      return <ConfirmEmailPage />;
    case SHARE_INVITE_PATH:
      return <ShareInvitePage />;
    default:
      return <App />;
  }
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <RenderErrorBoundary>
      <PublicOrApp />
    </RenderErrorBoundary>
  </StrictMode>,
);
