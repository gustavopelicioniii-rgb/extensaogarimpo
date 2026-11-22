// Ponto de entrada do pacote do Remotion (usado só pela renderização no worker).
import { registerRoot } from "remotion";
import { RemotionRoot } from "./Root";

registerRoot(RemotionRoot);
