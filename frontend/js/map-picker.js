// "Elegir en el mapa" in the dive form (TD-047): a modal dialog with the
// private map; pressing a point (or one of the diver's sites) fills latitude
// and longitude. Loaded on demand from view-dive-editor.js.
import { createDiveMap } from "./dive-map.js?v=20261129-4";
import { groupSites } from "./map-sites.js?v=20261129-4";

let picker = null;

function setField(field, value) {
  // Dot decimal: valid both for type="number" and for the text field with a
  // decimal parser. The events let the form's own validation see the change.
  field.value = value;
  field.dispatchEvent(new Event("input", { bubbles: true }));
  field.dispatchEvent(new Event("change", { bubbles: true }));
}

function readCoordinate(field) {
  const value = Number(String(field.value).trim().replace(",", "."));
  return field.value.trim() === "" || !Number.isFinite(value) ? null : value;
}

function createPicker() {
  const dialog = document.querySelector("#map-picker-dialog");
  const status = document.querySelector("#map-picker-status");
  const confirm = document.querySelector("#confirm-map-picker");
  const cancel = document.querySelector("#cancel-map-picker");
  let chosen = null;
  let target = null; // { form, onPicked }

  const map = createDiveMap(document.querySelector("#map-picker-map"), {
    mode: "pick",
    label: "Mapa para elegir la ubicación",
    onPick: (point) => {
      chosen = point;
      confirm.setAttribute("aria-disabled", "false");
    },
    // The status line is a live region: it reads the chosen point and zoom changes.
    announce: (text) => { status.textContent = text; }
  });

  confirm.addEventListener("click", () => {
    if (!chosen || !target) return;
    const { form, onPicked } = target;
    const hadLocation = readCoordinate(form.elements.latitude) !== null && readCoordinate(form.elements.longitude) !== null;
    setField(form.elements.latitude, chosen.latitude.toFixed(5));
    setField(form.elements.longitude, chosen.longitude.toFixed(5));
    // A point pressed on a map is never exact: approximate unless the diver
    // had already chosen a precision for an existing location.
    if (!hadLocation) setField(form.elements.locationPrecision, "approximate");
    dialog.close("picked");
    onPicked?.();
  });
  cancel.addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => { target = null; });

  return {
    open({ form, dives, onPicked }) {
      target = { form, onPicked };
      chosen = null;
      confirm.setAttribute("aria-disabled", "true");
      status.textContent = "Ningún punto elegido todavía.";
      dialog.showModal();
      map.setSites(groupSites(dives).map((site) => ({ ...site, description: site.name })), { fit: true });
      const latitude = readCoordinate(form.elements.latitude);
      const longitude = readCoordinate(form.elements.longitude);
      if (latitude !== null && longitude !== null && Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180) {
        map.showPoint({ latitude, longitude });
        status.textContent = `Ubicación actual: ${latitude.toFixed(5)}, ${longitude.toFixed(5)}. Pulsa otro punto para cambiarla.`;
      } else {
        map.clearPick();
      }
      map.focus();
    }
  };
}

export function openMapPicker(options) {
  picker ||= createPicker();
  picker.open(options);
}
