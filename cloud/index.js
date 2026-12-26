import {initializeApp} from 'firebase-admin/app'
import {getFirestore} from 'firebase-admin/firestore'
import {onRequest} from 'firebase-functions/v2/https'
import {serve} from './server.js'
const app=initializeApp()
export const thaiSonProduction=onRequest({secrets:['THAISON_R2_READ','THAISON_R2_WRITE'],region:'asia-southeast1',maxInstances:1,concurrency:4,memory:'512MiB',timeoutSeconds:55,serviceAccount:'thaison-prod-runtime@kiotviet-thaison.iam.gserviceaccount.com'},
 (req,res)=>serve(req,res,getFirestore(app,'thaison-production')))
