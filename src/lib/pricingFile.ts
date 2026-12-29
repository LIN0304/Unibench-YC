/*
 * The prices we checked by hand (data/pricing/models.json), without the
 * models nobody outside can use (publicModels.ts).
 */
import file from "../../data/pricing/models.json";
import { isHeld } from "./publicModels";

const pricing = {
  ...file,
  models: file.models.filter((m) => !isHeld(m.modelId, m.modelName)),
};
export default pricing;
