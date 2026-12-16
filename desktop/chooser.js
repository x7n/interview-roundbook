const $ = (id) => document.getElementById(id);
const api = window.roundbookFixture;
let selected = false;
let busy = false;
let home = "";
function destination() {
  $("destination").textContent = `Desktop fixture profile: ${home}/profiles/${$("name").value || "default"}`;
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
async function start(mode, profile, snapshot) {
  if (busy) return;
  busy = true;
  $("error").textContent = "";
  try {
    await api.start({ mode, profile, snapshot });
  } catch (error) {
    $("error").textContent = error.message;
  } finally { busy = false; }
}
$("open").addEventListener("click", () => start("open", $("existing").value));
$("existing").addEventListener("change", async () => {
  $("snapshot").replaceChildren(new Option("Choose an older snapshot", ""));
  $("recover").disabled = true;
  if (!$("existing").value) return;
  try {
    for (const snapshot of await api.snapshots($("existing").value)) {
      $("snapshot").append(new Option(new Date(snapshot.modified).toLocaleString(), snapshot.name));
    }
  } catch (error) { $("error").textContent = error.message; }
});
$("snapshot").addEventListener("change", () => { $("recover").disabled = !$("snapshot").value; });
$("recover").addEventListener("click", () => start("recover", $("existing").value, $("snapshot").value));
$("name").addEventListener("input", destination);
$("new").addEventListener("click", () => start("new", $("name").value || "default"));
$("import").addEventListener("click", () => start("import", $("name").value || "default"));
$("choose").addEventListener("click", async () => {
  const source = await api.chooseSource();
  selected = !!source;
  $("import").disabled = !selected;
  $("source").textContent = source ? `Source: ${source.path} · modified ${new Date(source.modified).toLocaleString()}${source.bytes > 2 * 1024 ** 3 ? " · exceeds the current web restore limit" : ""}` : "No fixture selected.";
});
void loadProfiles().catch((error) => { $("error").textContent = error.message; });
