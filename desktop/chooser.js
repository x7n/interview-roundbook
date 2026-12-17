const $ = (id) => document.getElementById(id);
const api = window.roundbookFixture;
let selected = false;
let busy = false;
let home = "";
const personal = api.personal;
if (!personal) {
  document.title = "Choose a fixture profile";
  $("heading").textContent = "Choose a fixture profile";
  $("intro").textContent = "This unfinished pilot is for disposable fixtures only. Do not import personal work.";
  $("existing-label").textContent = "Existing fixture profiles";
  $("new").textContent = "Create empty fixture";
  $("choose").textContent = "Choose fixture backup or database";
  $("source").textContent = "No fixture selected.";
}
function destination() {
  $("destination").textContent = `Desktop ${personal ? "" : "fixture "}profile: ${home}/profiles/${$("name").value || "default"}`;
}

async function loadProfiles() {
  const result = await api.profiles();
  const { profiles } = result;
  home = result.home;
  for (const profile of profiles) {
    const option = document.createElement("option");
    option.value = profile.name;
    option.textContent = profile.active ? profile.name : `${profile.name} · recovery needed`;
    $("existing").append(option);
  }
  destination();
}
async function start(mode, profile, snapshot, generation) {
  if (busy) return;
  busy = true;
  $("error").textContent = "";
  try {
    await api.start({ mode, profile, snapshot, generation });
  } catch (error) {
    $("error").textContent = error.message;
  } finally { busy = false; }
}
$("open").addEventListener("click", () => start("open", $("existing").value));
$("existing").addEventListener("change", async () => {
  $("snapshot").replaceChildren(new Option("Choose an older snapshot", ""));
  $("recover").disabled = true;
  $("generation").replaceChildren(new Option("Choose saved work", ""));
  $("switch").disabled = true;
  if (!$("existing").value) return;
  try {
    for (const snapshot of await api.snapshots($("existing").value)) {
      const kind = snapshot.name === "original.roundbook-backup" ? "Original import" : snapshot.name.startsWith("before-update-") ? "Before update" : "Before restore";
      const id = snapshot.name.match(/[0-9a-f]{8}-/)?.[0].slice(0, 8);
      $("snapshot").append(new Option(`${kind} · ${new Date(snapshot.modified).toLocaleString()}${id ? ` · ${id}` : ""}`, snapshot.name));
    }
    for (const generation of await api.generations($("existing").value)) {
      $("generation").append(new Option(`Saved work · ${new Date(generation.modified).toLocaleString()} · ${generation.id.slice(0, 8)}`, generation.id));
    }
  } catch (error) { $("error").textContent = error.message; }
});
$("snapshot").addEventListener("change", () => { $("recover").disabled = !$("snapshot").value; });
$("recover").addEventListener("click", () => start("recover", $("existing").value, $("snapshot").value));
$("generation").addEventListener("change", () => { $("switch").disabled = !$("generation").value; });
$("switch").addEventListener("click", () => start("generation", $("existing").value, undefined, $("generation").value));
$("name").addEventListener("input", destination);
$("new").addEventListener("click", () => start("new", $("name").value || "default"));
$("import").addEventListener("click", () => start("import", $("name").value || "default"));
$("choose").addEventListener("click", async () => {
  const source = await api.chooseSource();
  selected = !!source;
  $("import").disabled = !selected;
  $("source").textContent = source ? `Source: ${source.path} · modified ${new Date(source.modified).toLocaleString()}${source.bytes > 2 * 1024 ** 3 ? " · exceeds the current web restore limit" : ""}` : personal ? "No backup selected." : "No fixture selected.";
});
void loadProfiles().catch((error) => { $("error").textContent = error.message; });
