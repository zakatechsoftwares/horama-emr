import {redirect} from "next/navigation";
import PlatformSignIn from "./PlatformSignIn";
// One operator sign-in page: when the operator service runs its own Google sign-in, send old links there.
export const dynamic = "force-dynamic";
export default function Platform(){
 const operator = process.env.OPERATOR_ORIGIN;
 if (operator && /^https:\/\/[a-z0-9.-]+$/.test(operator)) redirect(operator + "/");
 return <PlatformSignIn/>;
}
