export function localTarget(name,project){
 if(name!=='production'||project!=='kiotviet-thaison'||process.env.GCLOUD_PROJECT!==project||
 process.env.K_SERVICE!=='thaisonproduction'||process.env.FUNCTION_TARGET!=='thaiSonProduction'||
 process.env.FIRESTORE_EMULATOR_HOST||process.env.FUNCTIONS_EMULATOR)throw Error('Invalid destination')
 return {book:'thaiSon/production',sample:false}
}
