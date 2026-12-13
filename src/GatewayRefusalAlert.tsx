import { css } from "@emotion/react";
import { Alert, Button } from "@mui/material";
import React from "react";
import { useL10n } from "./localization";
import { GatewayRefusal } from "./search-providers/bloomGateway";

// Says why Bloom's gateway refused a search: a warning, with a Sign In button when the host can
// sign the user in, or an error for an account that may not use it.
export const GatewayRefusalAlert: React.FunctionComponent<{
  refusal?: GatewayRefusal;
  sourceLabel: string;
  // Asks the host to sign the user in to Bloom. Without it, the warning offers no button.
  onSignIn?: () => void;
}> = (props) => {
  const l10n = useL10n();
  if (props.refusal === "needsLogin")
    return (
      <Alert severity="warning" sx={{ marginTop: 2, "& .MuiAlert-message": { flex: 1 } }}>
        {l10n("Account.SignInToUseFeature", "To use this feature you need to be signed into Bloom.")}
        {props.onSignIn && (
          <div
            css={css`
              display: flex;
              justify-content: flex-end;
              margin-top: 8px;
            `}
          >
            <Button variant="contained" size="small" onClick={props.onSignIn}>
              {l10n("Account.SignIn", "Sign In")}
            </Button>
          </div>
        )}
      </Alert>
    );
  if (props.refusal === "blocked")
    return (
      <Alert severity="error" sx={{ marginTop: 2 }}>
        {l10n("ImageLibrary.ProblemReachingSource", "There was a problem reaching {0}. If this continues, use the option under \"More\" on the right.", props.sourceLabel)}
      </Alert>
    );
  return null;
};
