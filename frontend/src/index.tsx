/* @refresh reload */
import { render } from "solid-js/web";
import "@fontsource-variable/golos-text/wght.css";        // интерфейс: кириллица Paratype, грузится по unicode-range
import "@fontsource-variable/roboto-condensed/wght.css";  // даты, числа, заголовки — плотность «стартового протокола»
import "./shared/styles/index.css";
import App from "./app/App";

const root = document.getElementById("root");
if (!root) throw new Error("Не найден контейнер #root");
render(() => <App />, root);
