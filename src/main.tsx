import React from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App";

const root = createRoot(document.getElementById("root")!);
root.render(
  <React.StrictMode>
    {/* This page has no Bloom Library login to add, so the gateway refuses its keyless Pixabay
        searches; enter a Pixabay key of your own to search Pixabay here. */}
    <App
      onConfirmSelection={() => {}}
      gatewayBaseUrl="https://api.bloomlibrary.org/v1/gateway"
    />
  </React.StrictMode>,
);
