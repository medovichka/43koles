/* @refresh reload */
import { render } from "solid-js/web";
import "./shared/styles/index.css";
import App from "./app/App";

const root = document.getElementById("root");
if (!root) throw new Error("Не найден контейнер #root");
render(() => <App />, root);
