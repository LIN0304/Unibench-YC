/*
 * The makers' own release records (data/frontier/registry.json), without the
 * models nobody outside can use (publicModels.ts).
 */
import file from "../../data/frontier/registry.json";
import { isHeld } from "./publicModels";

const releaseRegistry = {
  ...file,
  models: file.models.filter((m) => !isHeld(m.id, m.name)),
};
export default releaseRegistry;
