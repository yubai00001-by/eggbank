import { simulate } from "./offline.js";
window.bankDemo = simulate;
import { Player } from "../app/community.jsx";
import React from "react";
import { createRoot } from "react-dom/client";
import Page from "../app/page.jsx";
createRoot(document.getElementById("app")).render(
  <>
    <Page />
    <Player />
  </>,
);
