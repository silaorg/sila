import { mount } from "svelte";
import { HesweAiApp } from "@heswe/client";

if (navigator.platform.startsWith("Mac")) document.documentElement.classList.add("ai-mac");

mount(HesweAiApp, { target: document.getElementById("app") });
