const fs = require('fs');
const https = require('https');
const fetch = require('node-fetch');
const schedule = require('node-schedule');
const { stringify } = require('querystring');
const cookieParser = require("cookie-parser");
var { randomBytes } = require('crypto');
const jwt_decode = require("jwt-decode");
const XLSX = require('xlsx');


require('dotenv').config({ path: `${__dirname}/../config.env` });
const {initHealth,readHealthData,writeUserLandingsToHealthJson,writeApiErrorsToHealthJson} = require('./health-controller');
const CryptoJS = require('crypto-js');
const masterKey = CryptoJS.enc.Hex.parse(process.env.ENCRYPTION_SECRET_KEY);
const contractPathFO = process.env.CONTRACT_PATH_FO;
const contractPathCD = process.env.CONTRACT_PATH_CD;
const contractPathCM = process.env.CONTRACT_PATH_CM;
const contractPathBSEFO = process.env.CONTRACT_PATH_BSEFO;
const contractPathBSECM = process.env.CONTRACT_PATH_BSECM;
const contractPathMCX = process.env.CONTRACT_PATH_MCX;
const contractPathIndex = process.env.CONTRACT_PATH_INDEX;
const priceAlertAllowedSeriesPath = process.env.PRICE_ALERT_ALLOWED_SERIES
let contractPathUCC = process.env.CONTRACT_PATH_UCC;
const errLogFolder = process.env.ERR_LOG_FOLDER;
const infoLogFolder = process.env.INFO_LOG_FOLDER;
let isBseEnable = process.env.isBseEnable;
let isMcxEnable = process.env.isMcxEnable;
let isWeekendOff = process.env.isWeekendOff;
//market hours
const marketStartFO= process.env.MARKET_START_FO;
const marketCloseFO= process.env.MARKET_CLOSE_FO;
const marketStartMCX = process.env.MARKET_START_MCX;
//#region  if current month is between November and March, use MARKET_CLOSE_MCX_NOV_MAR, otherwise use MARKET_CLOSE_MCX_APR_OCT 
let marketCloseMCX ;
const currentMonth = new Date().getMonth() + 1; // getMonth() returns 0-11
if (currentMonth >= 11 || currentMonth <= 3) {
    marketCloseMCX = process.env.MARKET_CLOSE_MCX_NOV_MAR;
} else {
    marketCloseMCX = process.env.MARKET_CLOSE_MCX_APR_OCT;
}
//#endregion
const mcxAutoSquareoffTime = process.env.MCX_AUTO_SQUAREOFF_TIME;
const mcxSessionBreaker = process.env.MCX_SESSION_BREAKER;
const marketCloseFO12hr = convertTo12Hour(marketCloseFO);
let disabledWeekendDays = process.env.DISABLED_WEEKEND_DAYS;
const queryCookieName = 'onetouch_c';
const queryCookieEnabled = true;
const legacyQueryCookiePaths = ['/', '/alert', '/insta', '/strategybot'];
const queryCookieMaxAge = 24 * 60 * 60 * 1000;
let eqScriptEndpoint = process.env.EQUITY_SCRIPT_ENDPOINT;

const gifPathJson = process.env.GIF_PATH_JSON;
let dayOffPath = process.env.DAYOFF_PATH;

let contractTimer = process.env.CONTRACT_TIMER;
contractTimer = contractTimer.split(':').reverse().join(' ');

let closeNodeTimer = process.env.CLOSE_NODE_TIMER;


closeNodeTimer = closeNodeTimer.split(':').reverse().join(' ');

const encryptionKey = CryptoJS.HmacSHA256('render-payload-encryption', masterKey);
const authenticationKey = CryptoJS.HmacSHA256('render-payload-authentication', masterKey);

function encryptPayload(value) {
    const iv = CryptoJS.lib.WordArray.random(16);
    const ciphertext = CryptoJS.AES.encrypt(JSON.stringify(value), encryptionKey, {
        iv,
        mode: CryptoJS.mode.CBC,
        padding: CryptoJS.pad.Pkcs7,
    }).ciphertext.toString(CryptoJS.enc.Hex);

    const ivHex = iv.toString(CryptoJS.enc.Hex);
    const authenticatedValue = `${ivHex}:${ciphertext}`;
    const mac = CryptoJS.HmacSHA256(authenticatedValue, authenticationKey).toString(CryptoJS.enc.Hex);

    return { iv: ivHex, ciphertext, mac };
}

const env = process.env.ENV;
const prod_env = process.env.PROD_ENV.toLowerCase()
const mixpanelToken = prod_env === 'uat' ? process.env.MIXPANEL_CREDS_UAT : process.env.MIXPANEL_CREDS_PROD;
let contractFileCM;
let contractFileFO;
let contractFileCD;
let contractFileBSECM;
let contractFileBSEFO;
let fileDayoff;
let fileUCC;
let freezeLimitFile;

let stockArr = [];
let cashArr = [];
let uccArr = [];
let dayOffsArr = [];
let freezeLimitArr = [];
let EQScriptData = [];
let FileReadDetails = {
    "INDEX":
    {
        "File":'NA',
        "Count":0,
        "LastModified":"-"
    },
    "PRICEALERT_ALLOWED_SERIES":
    {
        "File":'NA',
        "Count":0,
        "LastModified":"-"
    },
    "NSEFO":
    {
        "File":'NA',
        "Count":0,
        "LastModified":"-"
    },
    "NSECM":
    {
        "File":'NA',
        "Count":0,
        "LastModified":"-"
    },
    "NSECD":
    {
        "File":'NA',
        "Count":0,
        "LastModified":"-"
    },
    "BSEFO":
    {
        "File":'NA',
        "Count":0,
        "LastModified":"-"
    },
    "BSECM":
    {
        "File":'NA',
        "Count":0,
        "LastModified":"-"
    },
    "MCX":
    {
        "File":'NA',
        "Count":0,
        "LastModified":"-"
    },
    "UCC":
    {
        "File":'NA',
        "Count":0,
        "LastModified":"-"
    },
    "DAYOFF":
    {
        "File":'NA',
        "Count":0,
        "LastModified":"-"
    },
}



let fnoUrl = 
    `https://preferred.kotaksecurities.com/security/production/TradeApiInstruments_FNO_${getCustomDate(new Date()).fullDateLink}.txt`;
let cashUrl = 
    `https://preferred.kotaksecurities.com/security/production/TradeApiInstruments_CASH_${getCustomDate(new Date()).fullDateLink}.txt`;


let allMap = new Map();
let futFOExpDictionary = new Map();
let futCDExpDictionary1 = new Map();
let futCDExpDictionary2 = new Map();
let futMCXExpDictionary = new Map();
let map_Expiry = new Map();

let stockMap = new Map();
let stockExpiryMap = new Map();
let stockSymbolsMap = new Map();
let futstockSymbolsMap = new Map();
let ocStockSymbolsObj = {};
// let ocSymbols = ['NIFTY','BANKNIFTY','FINNIFTY','MIDCPNIFTY','NIFTYNXT50','SENSEX','BANKEX'];
let ocSymbols = ['NIFTY','BANKNIFTY','FINNIFTY','MIDCPNIFTY','SENSEX','BANKEX','FOCIT'];
let SB_symbolsForMCX = process.env.SB_symbolsForMCX; //value can be * or comma separated list of symbols like CRUDEOIL,NATURALGAS,GOLDM,SILVERM or empty array
let SB_symbolsForMCXarr = [];
if(process.env.isMcxEnableForBOT == 'true'){
    ocSymbols.push('CRUDEOIL','GOLDM'); //added in ocSymbols for adding these symbols in ocStockSymbolObj for faster oc load since these are indices
    if(SB_symbolsForMCX!="*") SB_symbolsForMCXarr = SB_symbolsForMCX.split(',').map(e=>e.trim().toUpperCase());
}
else{
    SB_symbolsForMCXarr = [];
}
let excgTokenOrSymbolNameMap = new Map();

let cmSymbols = {};

let allTradesInterval;
let readFOFlag = false;
let readBSEFOFlag = false;
let readCMFlag = false;
let readBSECMFlag = false;
let readCDFlag = false;
let readMCXFlag = false;
let allTrades;
let symbolFullNameMap = {}; 
/*
const tempcompactAllTradesWithSchemaFormat = {
  schema: {                         // decode map (sent once)
    cash: ["ET", "F", "SRS"],               // [token, fullName, series]
    opt:  ["ET", "S"],              // [token, strike]
    fut:  ["ET"],                   // [token]
    meta: ["TG"]                   // [expiryTag]
  },
  data: {
    SYMBOL: {                       // grouped by symbol name
      EXCHANGE: {                   // grouped by exchange (NSE/BSE/NFO/BFO/NCD/MCX)
        
        // For cash (NSE/BSE only):
        cash: [                     // array of cash rows
          ["ET", "F", "SRS"],                     // each row follows schema.cash
        ],

        // For derivatives (NFO/BFO/NCD/MCX):
        "dd-mm-yyyy": {             // grouped by expiry date (time stripped)
          meta: ["TG"],                 // expiry tag (M/W/L)
          XX: [["ET"]," ...other"],          // futures array, each row follows schema.fut
          CE: [["ET", "S"], " ...other"],       // call options, each row follows schema.opt
          PE: [["ET", "S"], " ...other"],       // put options, each row follows schema.opt
        }
      }
    }
  }
}
*/

// All trades for prices alert module
let compactAllTradesWithSchema = {
    schema: {
        cash: ["ET", "F", "SRS"],
        opt: ["ET", "S"],
        fut: ["ET"],
        meta: ["TG"],
    },
    data: {},
};

let cookieSecurity = 'samesite=strict;secure;HttpOnly'


let cmEntries = [];
const bseIndexTokenSymbols = new Set();

const fallBackIndexObj = {
  price: 33.75,
  tickSize: 0.05,
  lotSize: 1,
  series: "EQ",
  segment: "CASH",
  isin: "INE945J01027",
  scripCode: 503641,
};

try {
  let cmFile = null;
  let latestDateIndexFileRead;
  fs.readdirSync(contractPathIndex).forEach((file) => {
    if (!cmFile && file.toLowerCase() == "indextokens.csv") {
      cmFile = file;
    }
  });

  if (cmFile) {
    fs.readFileSync(`${contractPathIndex}${cmFile}`, "utf-8")
      .split("\n")
      .forEach((row) => {
        const columns = row.split(",");
        const rawToken = columns[1]?.trim();

        //Skip header rows and invalid entries; token must be a valid negative integer
        if (!rawToken || isNaN(parseInt(rawToken, 10)) || parseInt(rawToken, 10) >= 0) return;

        // CSV columns: [0]symbolName [1]token [2]fullName [3]exchange [4]price [5]tickSize [6]lotSize [7]series [8]segment [9]isin [10]scripCode
        const symbolIndex = rawToken;
        const symbolName = columns[0].trim();
        const symbolFullName = columns[2]?.trim();
        const eqScriptFullName = columns[6]?.trim() || symbolFullName;
        const exchange = columns[3]?.trim();

        if (exchange?.toUpperCase() == 'BSE' && symbolName) {
            bseIndexTokenSymbols.add(symbolName.toUpperCase());
        }

        //!used fallback
        const price = fallBackIndexObj.price; 
        const tickSize = fallBackIndexObj.tickSize; 
        const lotSize = fallBackIndexObj.lotSize; 
        const series =  fallBackIndexObj.series; 
        const segment = fallBackIndexObj.segment; 
        const isin = fallBackIndexObj.isin; 
        const scripCode = fallBackIndexObj.scripCode; 

        cmEntries.push(
          `${symbolIndex}|${symbolName}|${symbolFullName}|${price}|0|0|${tickSize}|${lotSize}|${series}|${segment}|${exchange}|${isin}|1|${scripCode}|-|${eqScriptFullName || symbolFullName}`,
        );
      });

        latestDateIndexFileRead = fs.statSync(`${contractPathIndex}${cmFile}`).mtime;

        FileReadDetails['INDEX'].File = cmFile;
        FileReadDetails['INDEX'].Count = cmEntries.length;
        FileReadDetails['INDEX'].LastModified = formatDate(latestDateIndexFileRead);

        console.log(`[INDEX] Loaded index token:  entries:${cmEntries.length}`);
  } else {
    console.error(`[INDEX] No index_tokens CSV found in ${contractPathIndex} — cmEntries will be empty`);
    errLog(`[INDEX] No index_tokens CSV found in ${contractPathIndex} — cmEntries will be empty`);
  }
} catch (e) {
  console.error(`[INDEX] Failed to load index_tokens CSV: ${e.message}`);
  errLog(`[INDEX] Failed to load index_tokens CSV: ${e.message}`);
}

const { nseSeries: NSE_ALLOWED_SERIES, bseSeries: BSE_ALLOWED_SERIES } = loadAllowedSeries();

let freezeLimitObj = {};

function getLogTime() {
    const date = new Date();
    return `${date.getHours()}:${date.getMinutes()}:${date.getSeconds()}:${date.getMilliseconds()}`;
}


function openWriteStreams() {
    try{
        const file1 = fs.createWriteStream('data/FO/contract.txt');
        https.get(fnoUrl, function(response) {
            response.pipe(file1);
            if(isBseEnable == 'true') readContractFileBSEFO();

            file1.on('finish', () => {
                file1.close();
                if(env != 'prod') console.log(`[CONTRACT_DEV ${getLogTime()}] FNO Contract Downloaded`);
                readContractFileNSEFO();
                readContractFileNSECD();
                if(isMcxEnable == 'true') readContractFileMCX();
            });
        });

        const file2 = fs.createWriteStream('data/CM/contract-cm.txt');
        https.get(cashUrl, function(response) {
            response.pipe(file2);
            if(isBseEnable == 'true') readContractBSECMFile();

            file2.on('finish', () => {
                file2.close();
                if(env != 'prod') console.log(`[CONTRACT_DEV ${getLogTime()}] Cash Contract Downloaded`);
                readContractFileNSECM();
            });
        });
    }
    catch(e){
        errLog("Error occured in openWriteStreams : "+ e);
    }
    
}

const closeNodeJob = schedule.scheduleJob(`${closeNodeTimer} * * 1-5`, function (){
    if(env == 'prod') {
        if(env != 'prod') console.log('Closing Application...');
        process.exit();
    }
});

let cacheVersion;
let cacheVersionPath;
let ServerInitializeTime;
const job = schedule.scheduleJob(`${contractTimer} * * 1-5`, function() {
    // if (env === 'dev') {
    //     openWriteStreams();
    // } else if (env === 'prod') {
    //     readContractFile();
    //     readContractCMFile();
    // }
    readContractFileNSEFO();
    readContractFileNSECD();
    readContractFileNSECM();
    if(isMcxEnable == 'true') readContractFileMCX();
    if(isBseEnable == 'true') {
        readContractFileBSEFO();
        readContractBSECMFile();
    }

    let date = new Date();
    let year = date.getFullYear();
    let monthIndex = date.getMonth() + 1;
    if (monthIndex < 10) monthIndex = '0' + monthIndex;
    let day = date.getDate();
    if (day < 10) day = '0' + day;
    let hour = date.getHours();
    if (hour < 10) hour = '0' + hour;
    let minute = date.getMinutes();
    if (minute < 10) minute = '0' + minute;

    cacheVersion = `${year}${monthIndex}${day}${hour}${minute}`;
    cacheVersionPath = `${year}${monthIndex}${day}${hour}`;

    ServerInitializeTime = formatDate(date);
    allTradesInterval = setInterval(() => {

        let success = true // means all files will be read
        if(!readCMFlag || !readFOFlag || !readCDFlag) success = false
        if(isBseEnable == 'true' && (!readBSEFOFlag || !readBSECMFlag)) success = false
        if(isMcxEnable == 'true' && (!readMCXFlag)) success = false

        if(success){
            //Get All Trades
            allTrades = getAllTrades();
            compactAllTradesWithSchema = buildcompactAllTradesWithSchema(allTrades); //Convert all trades into a schema-based compact payload to reduce API response size.
            symbolFullNameMap = extractCashEntriesForLiteSearch(compactAllTradesWithSchema); //Extract NSE/BSE cash rows from the compact payload for lightweight symbol search.
            clearInterval(allTradesInterval);
        }

        // if(readCMFlag && readFOFlag && readCDFlag && readMCXFlag){
        //     if(isBseEnable == 'true'){
        //         if(readBSEFOFlag && readBSECMFlag){
        //             //Get All Trades
        //             allTrades = getAllTrades();
        //             clearInterval(allTradesInterval);
        //         }
        //     }
        //     else {
        //         //Get All Trades
        //         allTrades = getAllTrades();
        //         clearInterval(allTradesInterval);
        //     }
            
        // }
    }, 1000);
});

// if (env === 'dev') {
//     openWriteStreams();
// } else if (env === 'prod') {
//     readContractFile();
//     readContractCMFile();
// }
// openWriteStreams();
readContractFileNSEFO();
readContractFileNSECD();
readContractFileNSECM();
if(isMcxEnable == 'true') readContractFileMCX();
if(isBseEnable == 'true') {
    readContractFileBSEFO();
    readContractBSECMFile();
}
let date = new Date();
let year = date.getFullYear();
let monthIndex = date.getMonth() + 1;
if (monthIndex < 10) monthIndex = '0' + monthIndex;
let day = date.getDate();
if (day < 10) day = '0' + day;
let hour = date.getHours();
if (hour < 10) hour = '0' + hour;
let minute = date.getMinutes();
if (minute < 10) minute = '0' + minute;

cacheVersion = `${year}${monthIndex}${day}${hour}${minute}`;
cacheVersionPath = `${year}${monthIndex}${day}${hour}`;
ServerInitializeTime = formatDate(date);


let allTradesApi = `/api/${cacheVersionPath}/allTrades/`
let ApiErrors = {};
ApiErrors ={
    '/api/getdayoffs/':{'GET_200':0},
    '/api/getStockMap/':{'GET_200':0},
    '/api/expiry/':{'GET_200':0},
    '/api/tableexpiry/':{'GET_200':0},
    '/api/tradeInfo/':{'GET_200':0},
    '/api/tradeTickSize/':{'GET_200':0},
    '/api/checkFIOI/':{'GET_200':0,'GET_404':0},
    '/api/tabledata/':{'GET_200':0, 'GET_202':0},
    '/api/futtabledata/':{'GET_200':0},
    '/api/ocStockSymbols/':{'GET_200':0},
    '/api/cmSymbols/':{'GET_200':0},
    '/api/allStrikes/':{'GET_200':0},
}
ApiErrors[allTradesApi]={
    'GET_200':0
}

const {MCX_SOCKET_SOURCE,isMcxEnableForBOT,API_BROKERAGE,API_GET_RDM_STRATEGIES,PORT,API_VALIDATION,API_VALIDATION_JWT,API_FETCH,API_REVALIDATION,API_PAYOFF_PRICE,API_PAYOFF_TIME,API_PAYOFF_IV,API_MARGIN_CAL,API_GET_BASKET,API_FETCH_INSTA_TRADES,API_FETCH_ORDERS,API_FETCH_ORDER_HISTORY,API_FETCH_ORDER_PLACEMENT,API_FETCH_ORDER_CANCEL,API_FETCH_ORDER_MODFIY,API_FETCH_AVAILABLE_MARGIN,API_FETCH_SEGMENT_CHECK,API_FETCH_GET_PREFERENCES,API_FETCH_SAVE_PREFERENCES,API_FETCH_CHART_BASE_URL,API_FETCH_CHART_SEARCH_URL,API_ALERT_NEOURL,API_ALERT_GETALL,API_ALERT_GETMAXALERT,API_ALERT_GETSPECIFIC,API_ALERT_ADD,API_ALERT_DELETE,API_ALERT_EDIT,API_ALERT_GETREADCOUNT,API_ALERT_SAVEREADCOUNT,API_STRAT_SOCKET,API_FAST_SOCKET,FUNDS_CM_EXCHG,SBACCESS,SB_OPEN_MAXLIMIT,SB_SAVED_MAXLIMIT,SB_FAQ,SB_HTU,CONTRACT_PATH_FO,CONTRACT_PATH_CD,CONTRACT_PATH_CM,CONTRACT_PATH_BSEFO,CONTRACT_PATH_BSECM,CONTRACT_PATH_MCX,CONTRACT_PATH_UCC,DAYOFF_PATH,CONTRACT_TIMER,CLOSE_NODE_TIMER,NSEFO_EXP_TIME,BSEFO_EXP_TIME,NSECD_EXP_TIME,MCX_EXP_TIME,MARKET_START_FO,MARKET_CLOSE_FO,MCX_AUTO_SQUAREOFF_TIME,MCX_SESSION_BREAKER,BOD_START_TIME,BOD_TIME,ERR_LOG_FOLDER,INFO_LOG_FOLDER,ENV,PROD_ENV,CORS_ORIGIN,FREEZE_LIMIT_MULTIPLIER,OI_BAR_INTERVAL,CONTRACT_PATH_INDEX,PRICE_ALERT_ALLOWED_SERIES} = {...process.env}
const ConfigDetails = {SB_symbolsForMCX,MCX_SOCKET_SOURCE,isMcxEnableForBOT,API_BROKERAGE,API_GET_RDM_STRATEGIES,isBseEnable,isWeekendOff,disabledWeekendDays,isMcxEnable,PORT,API_VALIDATION,API_VALIDATION_JWT,API_FETCH,API_REVALIDATION,API_PAYOFF_PRICE,API_PAYOFF_TIME,API_PAYOFF_IV,API_MARGIN_CAL,API_GET_BASKET,API_FETCH_INSTA_TRADES,API_FETCH_ORDERS,API_FETCH_ORDER_HISTORY,API_FETCH_ORDER_PLACEMENT,API_FETCH_ORDER_CANCEL,API_FETCH_ORDER_MODFIY,API_FETCH_AVAILABLE_MARGIN,API_FETCH_SEGMENT_CHECK,API_FETCH_GET_PREFERENCES,API_FETCH_SAVE_PREFERENCES,API_FETCH_CHART_BASE_URL,API_FETCH_CHART_SEARCH_URL,API_ALERT_NEOURL,API_ALERT_GETALL,API_ALERT_GETMAXALERT,API_ALERT_GETSPECIFIC,API_ALERT_ADD,API_ALERT_DELETE,API_ALERT_EDIT,API_ALERT_GETREADCOUNT,API_ALERT_SAVEREADCOUNT,API_STRAT_SOCKET,API_FAST_SOCKET,FUNDS_CM_EXCHG,SBACCESS,SB_OPEN_MAXLIMIT,SB_SAVED_MAXLIMIT,SB_FAQ,SB_HTU,CONTRACT_PATH_FO,CONTRACT_PATH_CD,CONTRACT_PATH_CM,CONTRACT_PATH_BSEFO,CONTRACT_PATH_BSECM,CONTRACT_PATH_MCX,CONTRACT_PATH_UCC,DAYOFF_PATH,CONTRACT_TIMER,CLOSE_NODE_TIMER,NSEFO_EXP_TIME,BSEFO_EXP_TIME,NSECD_EXP_TIME,MCX_EXP_TIME,MARKET_START_FO,MARKET_CLOSE_FO,MCX_AUTO_SQUAREOFF_TIME,MCX_SESSION_BREAKER,BOD_START_TIME,BOD_TIME,ERR_LOG_FOLDER,INFO_LOG_FOLDER,ENV,PROD_ENV,CORS_ORIGIN,FREEZE_LIMIT_MULTIPLIER,OI_BAR_INTERVAL,CONTRACT_PATH_INDEX,PRICE_ALERT_ALLOWED_SERIES}
allTradesInterval = setInterval(() => {
    
    let success = true // means all files will be read
    if(!readCMFlag || !readFOFlag || !readCDFlag) success = false
    if(isBseEnable == 'true' && (!readBSEFOFlag || !readBSECMFlag)) success = false
    if(isMcxEnable == 'true' && (!readMCXFlag)) success = false

    if(success){
        //Get All Trades
        allTrades = getAllTrades();
        compactAllTradesWithSchema = buildcompactAllTradesWithSchema(allTrades); //Convert all trades into a schema-based compact payload to reduce API response size.
        symbolFullNameMap = extractCashEntriesForLiteSearch(compactAllTradesWithSchema); //Extract NSE/BSE cash rows from the compact payload for lightweight symbol search.
        clearInterval(allTradesInterval);
    }
    // if(readCMFlag && readFOFlag && readCDFlag && readMCXFlag){
    //     if(isBseEnable == 'true'){          
    //         if(readBSEFOFlag && readBSECMFlag){
    //             //Get All Trades
    //             allTrades = getAllTrades();
    //             clearInterval(allTradesInterval);
    //         }
    //     }
    //     else {         
    //         //Get All Trades
    //         allTrades = getAllTrades();
    //         clearInterval(allTradesInterval);
    //     }
        
    // }
}, 1000);

function pad(number) {
    if ( number < 10 ) {
        return '0' + number;
    }
    return number;
}
function formatDate(date) {
    try {
        // let date = new Date();
        let year = date.getFullYear();
        let day = date.getDate();
        if (day < 10) day = '0' + day;
        let hour = date.getHours();
        if (hour < 10) hour = '0' + hour;
        let minute = date.getMinutes();
        if (minute < 10) minute = '0' + minute;
        let second = date.getSeconds();
        if (second < 10) second = '0' + second;
        let month = new Intl.DateTimeFormat('en-US', { month: 'short' }).format(date);

        return `${day}-${month}-${year} ${hour}:${minute}:${second}`
    } catch (error) {
       errLog("Error occured in formatDate : " + error);
    }
}

function getCustomDate(dt) {
    // 26MAY22
    // APR
    // 28-04-2022 15:40:00

    try{
        const date = new Date(dt);
        const month = new Intl.DateTimeFormat('en-US', { month: 'short' }).format(date).toUpperCase();

        let day = date.getDate();
        if (day < 10) day = '0' + day;

        let monthIndex = date.getMonth() + 1;
        if (monthIndex < 10) monthIndex = '0' + monthIndex;

        let year = date.getFullYear(); 

        let currentDate = new Date();
        // let hr = currentDate.getHours() <= 9 ? '0'+currentDate.getHours() : currentDate.getHours();
        // let min = currentDate.getMinutes() <= 9 ? '0'+currentDate.getMinutes() : currentDate.getMinutes();
        // let sec = currentDate.getSeconds() <= 9 ? '0'+currentDate.getSeconds() : currentDate.getSeconds();

        let time = `${pad(currentDate.getHours())}:${pad(currentDate.getMinutes())}:${pad(currentDate.getSeconds())}`;

        const fullDate = `${day}-${monthIndex}-${year} ${marketCloseFO}`;
        const fullDateLink = `${day}_${monthIndex}_${year}`;

        return {
            month,
            fullDate,
            day,
            fullDateLink,
            year
        }
    }
    catch(e){
        errLog("Error occured in getCustomDate : date: "+ dt + " error: " + e);
    }
    

}

function getCustomDateforAll(dt) {
    // 26MAY22
    // APR
    // 28-04-2022 15:40:00

    try {
        if (!map_Expiry.has(dt)) {
            const date = new Date(dt);
            const month = new Intl.DateTimeFormat('en-US', { month: 'short' }).format(date).toUpperCase();

            let day = date.getDate();
            if (day < 10) day = '0' + day;

            let monthIndex = date.getMonth() + 1;
            if (monthIndex < 10) monthIndex = '0' + monthIndex;

            let year = date.getFullYear();

            let currentDate = new Date();
            // let hr = currentDate.getHours() <= 9 ? '0'+currentDate.getHours() : currentDate.getHours();
            // let min = currentDate.getMinutes() <= 9 ? '0'+currentDate.getMinutes() : currentDate.getMinutes();
            // let sec = currentDate.getSeconds() <= 9 ? '0'+currentDate.getSeconds() : currentDate.getSeconds();

            let time = `${pad(currentDate.getHours())}:${pad(currentDate.getMinutes())}:${pad(currentDate.getSeconds())}`;

            const fullDate = `${day}-${monthIndex}-${year} ${marketCloseFO}`;
            const fullDateLink = `${day}_${monthIndex}_${year}`;

            map_Expiry.set(dt, 
                {month,
                fullDate,
                fullDateLink}
            );           
        }

        // if(env != 'prod') console.log(map_Expiry.get(dt));

        return map_Expiry.get(dt);
    }
    catch (e) {
       errLog("Error occured in getCustomDateforAll : " + e);
    }


}

function getTimeZoneOffset() {
    return -new Date().getTimezoneOffset() * 60;
}

function getQueryWithCookieFallback(req, res) {
    try {
        const requestQuery = req.query || {};
        const mode = requestQuery.Mode;

        if (!queryCookieEnabled || typeof mode !== 'string' || mode.toLowerCase() !== 'web') {
            return requestQuery;
        }

        const keysToStore = ['slt', 'ott', 'flag', 'rh', 'basket'];
        const hasSltOrOtt = Object.keys(req.query).find(key => key.toLowerCase() === "slt" || key.toLowerCase() === "ott");

        // Merge all same-name cookie instances from the raw header to handle duplicate-path cookies.
        const queryFromHeader = {};
        
        // Only use existing cookies if slt or OTT is NOT in the URL
        if (!hasSltOrOtt) {
            const cookieHeader = req.headers?.cookie || '';
            if (cookieHeader) {
                cookieHeader.split(';').forEach((pair) => {
                    const separatorIndex = pair.indexOf('=');
                    if (separatorIndex === -1) return;
                    const key = pair.slice(0, separatorIndex).trim();
                    if (key !== queryCookieName) return;

                    const rawValue = pair.slice(separatorIndex + 1).trim();
                    try {
                        const parsedValue = JSON.parse(decodeURIComponent(rawValue));
                        if (parsedValue && typeof parsedValue === 'object' && !Array.isArray(parsedValue)) {
                            Object.assign(queryFromHeader, parsedValue);
                        }
                    } catch (error) {}
                });
            }
        }

        const query = {
            ...queryFromHeader,
            ...req.query,
        };

        // Extract and store only the specified keys in cookie
        const cookieDataToStore = {};
        Object.keys(query).forEach(key => {
            if (keysToStore.includes(key.toLowerCase()) && query[key]) {
                cookieDataToStore[key] = query[key];
            }
        });

        if (Object.keys(cookieDataToStore).length) {
            // nTangle - Remove old path-scoped cookies so the app converges to a single root-scoped cookie.
            legacyQueryCookiePaths.forEach((legacyPath) => {
                res.clearCookie(queryCookieName, { path: legacyPath });
            });

            res.cookie(queryCookieName, JSON.stringify(cookieDataToStore), {
                sameSite: 'strict',
                secure: env === 'prod',
                httpOnly: true,
                path: '/',
                maxAge: queryCookieMaxAge,
            });
        } else {
            legacyQueryCookiePaths.forEach((legacyPath) => {
                res.clearCookie(queryCookieName, { path: legacyPath });
            });
        }

        return query;
    } catch (error) {
        errLog('Error occured in getQueryWithCookieFallback : ' + error);
        return req.query || {};
    }
}

let exchange = '';
let stockObj = {};

function readContractFileNSEFO() {
    try {
        let fileUrl;
        let latestDateFO;

        fs.readdirSync(contractPathFO).forEach(file => {
            // if (file.endsWith('.txt')){
            if (file.toLowerCase().startsWith('nse_fo_contract') && file.endsWith('.csv')){
                // fileUrl = contractPathFO + file;
                let fileState = fs.statSync(contractPathFO + file)
                if(!latestDateFO) {
                    latestDateFO = new Date(fileState.mtime)
                    fileUrl = contractPathFO + file;
                    contractFileFO = file;
                }
                else if(new Date(fileState.mtime) > latestDateFO) {
                    latestDateFO = new Date(fileState.mtime)
                    fileUrl = contractPathFO + file;
                    contractFileFO = file;
                } 
            }
        });

        if(env != 'prod') console.log(`[FILE ${getLogTime()}] ${contractFileFO}`);

        fs.readFile(fileUrl, 'utf8', (err, data) => {
            if (err) throw err;
            stockArr = data.split('\n');
            //#region Product to trade logic update: atleast one of the option scrip must be tradable
            const prtdToTradeObj = {}
            stockArr.forEach((row, index) => {
                const rowArr = row.split(',');
                if (isNaN(rowArr[0])) return;
                let expiry;
                const option = rowArr[6]?.replace(/(\r\n|\n|\r)/gm, '');
                if(rowArr[4]){
                    expiry= new Date((+rowArr[4]+315532800)*1000); // to convert from unix
                    let expiryUnix;
                    expiryUnix = new Date(expiry.setHours(23,50,0))
                    let m = new Date(expiryUnix);
                    let dd; let mm ;
                    mm = m.getMonth()+1;
                    let month = monthObj[mm];
                    if(m.getDate() <= 9){ dd = '0'+ m.getDate() }else{ dd = m.getDate()}
                    if(mm <= 9){ mm = '0'+ mm }else{ mm = mm}
                    let yyyy = (m.getFullYear())
                    let yy = (m.getFullYear()).toString().substring(2);
                    let updatedRow = dd+month+yy;                    
                    const currDate =  new Date();
                    currDate.setHours(0,0,0,0)
                    if(currDate>expiry) return;
                    if(option != 'CE' && option != 'PE') return;
                    const strike = rowArr[5]
                    const prtdToTrade = rowArr[7]
                    if(!prtdToTradeObj[`${rowArr[3]}_${updatedRow}_${strike}`]){
                        prtdToTradeObj[`${rowArr[3]}_${updatedRow}_${strike}`] = {}
                    }
                    prtdToTradeObj[`${rowArr[3]}_${updatedRow}_${strike}`][option] = prtdToTrade                 
                }
            })
            //#endregion
            
            stockArr.forEach((row, index) => {
                const rowArrAll = row.split(',').map(e=>e.trim());
                //if(rowArrAll[7] != 0 && rowArrAll[7] != '') return; //PrtdToTrade check
                if(rowArrAll[2] == 'FUTIDX' || rowArrAll[2] == 'FUTSTK' || rowArrAll[2] == 'OPTIDX' || rowArrAll[2] == 'OPTSTK' && rowArrAll.length > 1){
                    const rowArr = rowArrAll;
                    rowArr[5] = rowArr[5].replace( rowArr[5] ,rowArr[5]/100);
                    if (isNaN(rowArr[0])) return;
                    let expiryUnix;
                     let expiry;
                    const option = rowArr[6]?.replace(/(\r\n|\n|\r)/gm, '');
                    if(rowArr[4]){
                        //const expiry= new Date(rowArr[4])
                        expiryUnix= new Date((+rowArr[4]+315532800)*1000); // to convert from unix
                        expiryUnix = new Date(expiryUnix.setHours(23,50,0))
                        let m = new Date(expiryUnix);
                        let dd; let mm ;
                        mm = m.getMonth()+1;
                        let month = monthObj[mm];
                        if(m.getDate() <= 9){ dd = '0'+ m.getDate() }else{ dd = m.getDate()}
                        if(mm <= 9){ mm = '0'+ mm }else{ mm = mm}
                        let yyyy = (m.getFullYear())
                        let yy = (m.getFullYear()).toString().substring(2);
                        let updatedRow = dd+month+yy;
                        expiry = dd+month+yy;
                        //console.log(updatedRow)
                        //console.log(dd+ '-' +mm+ '-' + yyyy);
        
                        rowArr[4] = rowArr[4].replace( rowArr[4] ,updatedRow);
                        const currDate =  new Date();
                        //currDate.setHours(0,0,0,0)
                        //console.log(expiryUnix);
                        //console.log(currDate);
                        if(currDate>expiryUnix) return;
                    }
                    const exchg = 'NSE'//rowArr[10];
                    /*if(exchg == 'NSE-FX'){
                        // if(env != 'prod') console.log(exchg, option);
                        if (option == 'CE') {
                            const rowArrNext = stockArr[index + 1].split('|');
                            stockMap.set('NSECD_'+rowArr[0], [...rowArr, rowArrNext[0]]);
                        } else if (option == 'PE') {
                            const rowArrPrev = stockArr[index - 1].split('|');
                            stockMap.set('NSECD_'+rowArr[0], [...rowArr, rowArrPrev[0]]);
                        } else {
                            stockMap.set('NSECD_'+rowArr[0], [...rowArr]);
                        }
    
                        //storing to allMap
                        // allMap.set('NCD_'+rowArr[0], [...rowArr]);
                        allMap.set('NCD_'+rowArr[0]);
                        stockObj['NCD_'+rowArr[0]]={
                            nType:'NCD',
                            token:rowArr[0],
                            option:rowArr[14],
                            expiry:rowArr[4],
                            name:rowArr[1],
                            strike:rowArr[5],
                            multiplier: rowArr[12],
                            lotSize : rowArr[7]
                        }
                        exchange = 'NSECD';
                    }*/
                    if(exchg == 'NSE'){
                        // if(env != 'prod') console.log(exchg, option);
                        if (option == 'CE') {
                            const rowArrNext = stockArr[index + 1].split(',');
                            stockMap.set('NSEFO_'+rowArr[0], [...rowArr, rowArrNext[0]]);
                        } else if (option == 'PE') {
                            const rowArrPrev = stockArr[index - 1].split(',');
                            stockMap.set('NSEFO_'+rowArr[0], [...rowArr, rowArrPrev[0]]);
                        } else {
                            stockMap.set('NSEFO_'+rowArr[0], [...rowArr]);
                        }
    
                        //storing to allMap
                        // allMap.set('NFO_'+rowArr[0], [...rowArr]);
                        allMap.set('NFO_'+rowArr[0]);
                        stockObj['NFO_'+rowArr[0]]={
                            nType:'NFO',
                            token:rowArr[0],
                            option : rowArr[6],
                            expiry:rowArr[4],
                            name:rowArr[3],
                            strike:rowArr[5],
                            lotSize:rowArr[9],
                            multiplier:rowArr[71],
                            MaxTradeQty:rowArr[40]
                        }
                        exchange = 'NSEFO';
                    }
                    //Different Function Created For MCX as it's Contract File is Different               
                    /*else if(exchg == "MCX-CM"){
                        // if(env != 'prod') console.log(exchg, option);
                        if (option == 'CE') {
                            const rowArrNext = stockArr[index + 1].split('|');
                            stockMap.set('MCX_'+rowArr[0], [...rowArr, rowArrNext[0]]);
                        } else if (option == 'PE') {
                            const rowArrPrev = stockArr[index - 1].split('|');
                            stockMap.set('MCX_'+rowArr[0], [...rowArr, rowArrPrev[0]]);
                        } else {
                            stockMap.set('MCX_'+rowArr[0], [...rowArr]);
                        }
                        exchange = 'MCX';
    
                    }*/
    
                    // else if(exchg == 'COMMODITY'){
                    //     // if(env != 'prod') console.log(exchg, option);
                    //     if (option == 'CE') {
                    //         const rowArrNext = stockArr[index + 1].split('|');
                    //         stockMap.set('MCX_'+rowArr[0], [...rowArr, rowArrNext[0]]);
                    //     } else if (option == 'PE') {
                    //         const rowArrPrev = stockArr[index - 1].split('|');
                    //         stockMap.set('MCX_'+rowArr[0], [...rowArr, rowArrPrev[0]]);
                    //     } else {
                    //         stockMap.set('MCX_'+rowArr[0], [...rowArr]);
                    //     }
                    //     exchange = 'MCX';
                    // }
    
                    // if (option == 'CE') {
                    //     const rowArrNext = stockArr[index + 1].split('|');
                    //     stockMap.set(rowArr[0], [...rowArr, rowArrNext[0]]);
                    // } else if (option == 'PE') {
                    //     const rowArrPrev = stockArr[index - 1].split('|');
                    //     stockMap.set(rowArr[0], [...rowArr, rowArrPrev[0]]);
                    // } else {
                    //     stockMap.set(rowArr[0], [...rowArr]);
                    // }
    
                    // 'SYMBOL': ['EXP', 'EXP', 'EXP']
                    if (rowArr[6] && rowArr[6]?.replace(/(\r\n|\n|\r)/gm, '') !== 'XX') {
                        // 'SYMBOL': ['...|...', '...|...']
                        //updating the product to trade logic: at least one of them should be tradable 
                        const strike = (rowArr[5] * 100).toFixed(0)
                        if(prtdToTradeObj[`${rowArr[3]}_${expiry}_${strike}`] && +prtdToTradeObj[`${rowArr[3]}_${expiry}_${strike}`].CE != 0 && +prtdToTradeObj[`${rowArr[3]}_${expiry}_${strike}`].PE != 0) return;
                        if (stockSymbolsMap.has('NSEFO_'+rowArr[3])) {
                            const value = new Set([...stockSymbolsMap.get('NSEFO_'+rowArr[3]), rowArr]);
                            stockSymbolsMap.set('NSEFO_'+rowArr[3], [...value]);
                        } else {
                            stockSymbolsMap.set('NSEFO_'+rowArr[3], [rowArr]);
                        }
                        /*let tradeObj = {
                            nType:'NFO',
                            token:rowArr[0],
                            option : rowArr[6],
                            expiry:rowArr[4],
                            name:rowArr[3],
                            strike:rowArr[5],
                            lotSize:rowArr[9],
                            multiplier:rowArr[71]
                        }*/
                        if(ocSymbols.includes(rowArr[3])){
                            let tradeObj = {
                                nType:'NFO',
                                token:rowArr[0],
                                option : rowArr[6],
                                expiry:rowArr[4],
                                name:rowArr[3],
                                strike:rowArr[5],
                                lotSize:rowArr[9],
                                multiplier:rowArr[71],
                                MaxTradeQty:rowArr[40]

                            }
                            if (ocStockSymbolsObj[rowArr[3]]) {
                                // if(!ocStockSymbolsObj[rowArr[1]].includes(rowArr)){
                                //     ocStockSymbolsObj[rowArr[1]].push(rowArr)
                                // }
                                if(!ocStockSymbolsObj[rowArr[3]][rowArr[4]]){
                                    ocStockSymbolsObj[rowArr[3]][rowArr[4]] = [];
                                }
                
                                ocStockSymbolsObj[rowArr[3]][rowArr[4]].push(tradeObj)
                            } else {
                                ocStockSymbolsObj[rowArr[3]] = {}
                                ocStockSymbolsObj[rowArr[3]][rowArr[4]] = [tradeObj]
                            }
                        }
    
                        if (rowArr[6]) {
                            if (stockExpiryMap.has('NSEFO_'+rowArr[3])) {
                                const value = new Set([...stockExpiryMap.get('NSEFO_'+rowArr[3]), rowArr[4]]);
                                stockExpiryMap.set('NSEFO_'+rowArr[3], [...value]);
                            } else {
                                stockExpiryMap.set('NSEFO_'+rowArr[3], [rowArr[4]]);
                            }
                        }
                    }
                    // 10-11-2022 parth
                    else if(rowArr[6]?.replace(/(\r\n|\n|\r)/gm, '') == 'XX'){
                        if(futstockSymbolsMap.has('NSEFO_'+rowArr[3])) {
                            const value = new Set([...futstockSymbolsMap.get('NSEFO_'+rowArr[3]), stockObj['NFO_'+rowArr[0]]]);
                            futstockSymbolsMap.set('NSEFO_'+rowArr[3], [...value]);
                        } else {
                            futstockSymbolsMap.set('NSEFO_'+rowArr[3], [stockObj['NFO_'+rowArr[0]]]);
                        }
                    }
                    // if(env != 'prod') console.log(futstockSymbolsMap);
    
                    excgTokenOrSymbolNameMap.set(exchange+'_'+rowArr[0], rowArr);
    
                }
            });

            // logic for expiryTags in alerts
            // loop0
            // to update futCDExpDictionary1
            //commented As it's for FO and different CD function is created for this
            /*stockMap.forEach((value, key) => {
                if(value[0]){
                    let keyArr = key.split('_');
                    const exchange = keyArr[0];
                    const token = +keyArr[1];
                    const symbol = value[1];
                    let type = value[14]?.replace(/(\r\n|\n|\r)/gm, '');

                    if((type == 'XX') && (exchange == 'NSECD')){
                        let tempMon = new Date(value[4]).getMonth() + 1;
                        let tempYear = new Date(value[4]).getFullYear();
                        let lastMonthDate = new Date(tempYear, tempMon, 0).getDate();
                        let expDate = new Date(value[4]).getDate();

                        //console.log('lastmonth: ' +lastMonthDate);
                        //console.log('expDate: ' + expDate);
                        let difference = Math.abs(lastMonthDate - expDate);
                        if(difference <= 6){
                            let year = new Date(value[4]).getFullYear();
                            let month = getCustomDateforAll(value[4]).month;
                            let Expiry = value[4];

                            let futMapKey = symbol+'_'+month+year;
                            if(futCDExpDictionary1.has(futMapKey)){
                                let savedExpArr = futCDExpDictionary1.get(futMapKey);
                                savedExpArr.push(Expiry);
                                futCDExpDictionary1.set(futMapKey, savedExpArr);
                            }
                            else{
                                futCDExpDictionary1.set(futMapKey, [Expiry]);
                            }
                        }
                    }
                }
            })
            //Sorting each List of futCDExpDictionary1 Expiry Date by descending order
            futCDExpDictionary1.forEach(expArr => {
                expArr.sort((expA, expB)=>new Date(expB) - new Date(expA));
                // if(env != 'prod') console.log(expArr);
            });*/
            // loop1
            // to update futFOExpDictionary,futCDExpDictionary2
            stockMap.forEach((value,key) => {
                if(value[0]){
                    let keyArr = key.split('_');
                    const exchange = keyArr[0];
                    const token = +keyArr[1];
                    const symbol = value[3];
                    let type = value[6]?.replace(/(\r\n|\n|\r)/gm, '');

                    //commented As different CD function is created for this
                    /*if((type == 'XX') && (exchange == 'NSECD')){
                        let year = new Date(value[4]).getFullYear();
                        let month = getCustomDateforAll(value[4]).month;
                        let currentExpiry = getCustomDateforAll(value[4]).fullDate;

                        let futMapKey = symbol+'_'+month+year;
                        if(futCDExpDictionary2.has(futMapKey)){
                            let savedExpiryArr = futCDExpDictionary1.get(futMapKey);
                            savedExpiryArr.forEach(exp => {
                                futCDExpDictionary2.set(futMapKey, getCustomDateforAll(exp).fullDate);
                            });
                        }
                        else{
                            futCDExpDictionary2.set(futMapKey, currentExpiry);
                        }
                    }*/
                    if((type == 'XX') && (exchange == 'NSEFO')){
                        let year = new Date(value[4]).getFullYear();
                        let month = getCustomDateforAll(value[4]).month;
                        let currentExpiry = getCustomDateforAll(value[4]).fullDate;

                        let futMapKey = symbol+'_NSEFO'+'_'+month+year;
                        if(futFOExpDictionary.has(futMapKey)){
                            let savedExpiry = futFOExpDictionary.get(futMapKey);
                            if(currentExpiry > savedExpiry){
                                futFOExpDictionary.set(futMapKey, currentExpiry);
                            }
                        }
                        else{
                            futFOExpDictionary.set(futMapKey, currentExpiry);
                        }
                    }
                }
            });

            readFOFlag = true;
            if(env != 'prod') console.log(`[CONTRACT ${getLogTime()}] Read Contract NSEFO`);
            if(env == 'prod'){
                console.log(`[Read Contract FO] ${contractFileFO}, entries:${stockArr.length}`);
                errLog(`[Read Contract FO] ${contractFileFO}, entries:${stockArr.length}`);
            }
            FileReadDetails['NSEFO'].File = contractFileFO
            FileReadDetails['NSEFO'].Count = stockArr.length;
            FileReadDetails['NSEFO'].LastModified = formatDate(latestDateFO);
        });
    } catch (e) {
        errLog("Error occured in readContractFileNSEFO : "+ e);
    }
    
}

function readContractFileNSECD() {
    try {
        let fileUrl;
        let latestDateFO;

        fs.readdirSync(contractPathCD).forEach(file => {
            // if (file.endsWith('.txt')){
            if (file.toLowerCase().startsWith('nse_cd_contract') && file.endsWith('.csv')){
                // fileUrl = contractPathCD + file;
                let fileState = fs.statSync(contractPathCD + file)
                if(!latestDateFO) {
                    latestDateFO = new Date(fileState.mtime)
                    fileUrl = contractPathCD + file;
                    contractFileCD = file;
                }
                else if(new Date(fileState.mtime) > latestDateFO) {
                    latestDateFO = new Date(fileState.mtime)
                    fileUrl = contractPathCD + file;
                    contractFileCD = file;
                } 
            }
        });

        if(env != 'prod') console.log(`[FILE ${getLogTime()}] ${contractFileCD}`);

        fs.readFile(fileUrl, 'utf8', (err, data) => {
            if (err) throw err;
            stockArr = data.split('\n');
            //#region Product to trade logic update: atleast one of the option scrip must be tradableAdd commentMore actions
            const prtdToTradeObj = {}
            stockArr.forEach((row, index) => {
                const rowArr = row.split(',');
                if (isNaN(rowArr[0])) return;
                let expiry;
                const option = rowArr[6]?.replace(/(\r\n|\n|\r)/gm, '');
                if(rowArr[4]){
                    expiry= new Date((+rowArr[4]+315532800)*1000); // to convert from unix
                    let expiryUnix;
                    expiryUnix = new Date(expiry.setHours(23,50,0))
                    let m = new Date(expiryUnix);
                    let dd; let mm ;
                    mm = m.getMonth()+1;
                    let month = monthObj[mm];
                    if(m.getDate() <= 9){ dd = '0'+ m.getDate() }else{ dd = m.getDate()}
                    if(mm <= 9){ mm = '0'+ mm }else{ mm = mm}
                    let yyyy = (m.getFullYear())
                    let yy = (m.getFullYear()).toString().substring(2);
                    let updatedRow = dd+month+yy;                    
                    const currDate =  new Date();
                    currDate.setHours(0,0,0,0)
                    if(currDate>expiry) return;

                    if(option != 'CE' && option != 'PE') return;

                    const strike = rowArr[5]
                    const prtdToTrade = rowArr[8]
                    if(!prtdToTradeObj[`${rowArr[3]}_${updatedRow}_${strike}`]){
                        prtdToTradeObj[`${rowArr[3]}_${updatedRow}_${strike}`] = {}
                    }
                    prtdToTradeObj[`${rowArr[3]}_${updatedRow}_${strike}`][option] = prtdToTrade                                     
                }
            })
            //#endregion
            stockArr.forEach((row, index) => {
                const rowArrAll = row.split(',').map(e=>e.trim());
                //if(rowArrAll[8] != 0 && rowArrAll[8] != '') return; //PrtdToTrade check
               if(rowArrAll[2] == 'FUTCUR' || rowArrAll[2] == 'FUTIRC' || rowArrAll[2] == 'OPTCUR' || rowArrAll[2] == 'OPTIRC' && rowArrAll.length > 1){
                const rowArr = rowArrAll
                rowArr[5] = rowArr[5].replace(rowArr[5] ,rowArr[5]/10000000);
                if (isNaN(rowArr[0])) return;

                const option = rowArr[6]?.replace(/(\r\n|\n|\r)/gm, '');
                if(rowArr[4] && rowArr[4] != -1){
                 //const expiry= new Date(rowArr[4])
                 expiryUnix= new Date((+rowArr[4]+315532800)*1000); // to convert from unix
                 //console.log(expiryUnix);
                 let m = new Date(expiryUnix);
                 let dd; let mm ;
                 mm = m.getMonth()+1;
                 let month = monthObj[mm];
                 if(m.getDate() <= 9){ dd = '0'+ m.getDate() }else{ dd = m.getDate()}
                 let yy = (m.getFullYear()).toString().substring(2);
                 let updatedRow = dd+month+yy;
                 expiry = dd+month+yy;
                 //console.log(updatedRow)
 
                 rowArr[4] = rowArr[4].replace( rowArr[4] ,updatedRow);
                 const currDate =  new Date();
                 //currDate.setHours(0,0,0,0)
                 if(currDate>expiryUnix) return;
                }
                const exchg = 'NSE-FX'//rowArr[10];
                if(exchg == 'NSE-FX'){
                    // if(env != 'prod') console.log(exchg, option);
                    if (option == 'CE') {
                        const rowArrNext = stockArr[index + 1].split(',');
                        stockMap.set('NSECD_'+rowArr[0], [...rowArr, rowArrNext[0]]);
                    } else if (option == 'PE') {
                        const rowArrPrev = stockArr[index - 1].split(',');
                        stockMap.set('NSECD_'+rowArr[0], [...rowArr, rowArrPrev[0]]);
                    } else {
                        stockMap.set('NSECD_'+rowArr[0], [...rowArr]);
                    }

                    //storing to allMap
                    // allMap.set('NCD_'+rowArr[0], [...rowArr]);
                    allMap.set('NCD_'+rowArr[0]);
                    stockObj['NCD_'+rowArr[0]]={
                        nType:'NCD',
                        token:rowArr[0],
                        option:rowArr[6],
                        expiry:rowArr[4],
                        name:rowArr[3],
                        strike: rowArr[5],
                        multiplier: rowArr[70],
                        lotSize : rowArr[9],
                        MaxTradeQty:rowArr[38]
                    }
                    exchange = 'NSECD';
                }
                /*else if(exchg == 'NSE'){
                    // if(env != 'prod') console.log(exchg, option);
                    if (option == 'CE') {
                        const rowArrNext = stockArr[index + 1].split('|');
                        stockMap.set('NSEFO_'+rowArr[0], [...rowArr, rowArrNext[0]]);
                    } else if (option == 'PE') {
                        const rowArrPrev = stockArr[index - 1].split('|');
                        stockMap.set('NSEFO_'+rowArr[0], [...rowArr, rowArrPrev[0]]);
                    } else {
                        stockMap.set('NSEFO_'+rowArr[0], [...rowArr]);
                    }

                    //storing to allMap
                    // allMap.set('NFO_'+rowArr[0], [...rowArr]);
                    allMap.set('NFO_'+rowArr[0]);
                    stockObj['NFO_'+rowArr[0]]={
                        nType:'NFO',
                        token:rowArr[0],
                        option : rowArr[14],
                        expiry:rowArr[4],
                        name:rowArr[1],
                        strike:rowArr[5],
                        lotSize:rowArr[7],
                        multiplier:rowArr[12]
                    }
                    exchange = 'NSEFO';
                }                
                else if(exchg == "MCX-CM"){
                    // if(env != 'prod') console.log(exchg, option);
                    if (option == 'CE') {
                        const rowArrNext = stockArr[index + 1].split('|');
                        stockMap.set('MCX_'+rowArr[0], [...rowArr, rowArrNext[0]]);
                    } else if (option == 'PE') {
                        const rowArrPrev = stockArr[index - 1].split('|');
                        stockMap.set('MCX_'+rowArr[0], [...rowArr, rowArrPrev[0]]);
                    } else {
                        stockMap.set('MCX_'+rowArr[0], [...rowArr]);
                    }
                    exchange = 'MCX';

                }*/

                // else if(exchg == 'COMMODITY'){
                //     // if(env != 'prod') console.log(exchg, option);
                //     if (option == 'CE') {
                //         const rowArrNext = stockArr[index + 1].split('|');
                //         stockMap.set('MCX_'+rowArr[0], [...rowArr, rowArrNext[0]]);
                //     } else if (option == 'PE') {
                //         const rowArrPrev = stockArr[index - 1].split('|');
                //         stockMap.set('MCX_'+rowArr[0], [...rowArr, rowArrPrev[0]]);
                //     } else {
                //         stockMap.set('MCX_'+rowArr[0], [...rowArr]);
                //     }
                //     exchange = 'MCX';
                // }

                // if (option == 'CE') {
                //     const rowArrNext = stockArr[index + 1].split('|');
                //     stockMap.set(rowArr[0], [...rowArr, rowArrNext[0]]);
                // } else if (option == 'PE') {
                //     const rowArrPrev = stockArr[index - 1].split('|');
                //     stockMap.set(rowArr[0], [...rowArr, rowArrPrev[0]]);
                // } else {
                //     stockMap.set(rowArr[0], [...rowArr]);
                // }

                // 'SYMBOL': ['EXP', 'EXP', 'EXP']
                if (rowArr[6] && rowArr[6]?.replace(/(\r\n|\n|\r)/gm, '') !== 'XX') {
                    // 'SYMBOL': ['...|...', '...|...']
                    //updating the product to trade logic: at least one of them should be tradable 
                    const strike = (rowArr[5]*10000000).toFixed(0);
                    if(prtdToTradeObj[`${rowArr[3]}_${expiry}_${strike}`] && +prtdToTradeObj[`${rowArr[3]}_${expiry}_${strike}`].CE != 0 && +prtdToTradeObj[`${rowArr[3]}_${expiry}_${strike}`].PE != 0) return;
                    if (stockSymbolsMap.has('NSECD_'+rowArr[3])) {
                        const value = new Set([...stockSymbolsMap.get('NSECD_'+rowArr[3]), rowArr]);
                        stockSymbolsMap.set('NSECD_'+rowArr[3], [...value]);
                    } else {
                        stockSymbolsMap.set('NSECD_'+rowArr[3], [rowArr]);
                    }
                    /*let tradeObj = {
                        nType:'NCD',
                        token:rowArr[0],
                        option : rowArr[6],
                        expiry:rowArr[4],
                        name:rowArr[3],
                        strike:rowArr[5],
                        lotSize:rowArr[9],
                        multiplier:rowArr[71]
                    }*/
                    if(ocSymbols.includes(rowArr[3])){
                        let tradeObj = {
                            nType:'NCD',
                            token:rowArr[0],
                            option : rowArr[6],
                            expiry:rowArr[4],
                            name:rowArr[3],
                            strike:rowArr[5],
                            lotSize:rowArr[9],
                            multiplier:rowArr[71],
                            MaxTradeQty:rowArr[38]

                        }
                        if (ocStockSymbolsObj[rowArr[3]]) {
                            // if(!ocStockSymbolsObj[rowArr[1]].includes(rowArr)){
                            //     ocStockSymbolsObj[rowArr[1]].push(rowArr)
                            // }
                            if(!ocStockSymbolsObj[rowArr[3]][rowArr[4]]){
                                ocStockSymbolsObj[rowArr[3]][rowArr[4]] = [];
                            }
                            ocStockSymbolsObj[rowArr[3]][rowArr[4]].push(tradeObj)
                        } else {
                            ocStockSymbolsObj[rowArr[3]] = {}
                            ocStockSymbolsObj[rowArr[3]][rowArr[4]] = [tradeObj]
                        }
                    }

                    if (rowArr[6]) {
                        if (stockExpiryMap.has('NSECD_'+rowArr[3])) {
                            const value = new Set([...stockExpiryMap.get('NSECD_'+rowArr[3]), rowArr[4]]);
                            stockExpiryMap.set('NSECD_'+rowArr[3], [...value]);
                        } else {
                            stockExpiryMap.set('NSECD_'+rowArr[3], [rowArr[4]]);
                        }
                    }
                }
                // 10-11-2022 parth
                else if(rowArr[6]?.replace(/(\r\n|\n|\r)/gm, '') == 'XX'){
                    if(futstockSymbolsMap.has('NSECD_'+rowArr[3])) {
                        const value = new Set([...futstockSymbolsMap.get('NSECD_'+rowArr[3]), stockObj['NCD_'+rowArr[0]]]);
                        futstockSymbolsMap.set('NSECD_'+rowArr[3], [...value]);
                    } else {
                        futstockSymbolsMap.set('NSECD_'+rowArr[3], [stockObj['NCD_'+rowArr[0]]]);
                    }
                }
                // if(env != 'prod') console.log(futstockSymbolsMap);

                excgTokenOrSymbolNameMap.set(exchange+'_'+rowArr[0], rowArr);

               }

            });

            // logic for expiryTags in alerts
            // loop0
            // to update futCDExpDictionary1
            stockMap.forEach((value, key) => {
                if(value[0]){
                    let keyArr = key.split('_');
                    const exchange = keyArr[0];
                    const token = +keyArr[1];
                    const symbol = value[3];
                    let type = value[6]?.replace(/(\r\n|\n|\r)/gm, '');

                    if((type == 'XX') && (exchange == 'NSECD') && (value[2] == 'FUTCUR' || value[2] == 'FUTIRC' || value[2] == 'OPTCUR' || value[2] == 'OPTIRC')){
                        let tempMon = new Date(value[4]).getMonth() + 1;
                        let tempYear = new Date(value[4]).getFullYear();
                        let lastMonthDate = new Date(tempYear, tempMon, 0).getDate();
                        let expDate = new Date(value[4]).getDate();

                        //console.log('lastmonth: ' +lastMonthDate);
                        //console.log('expDate: ' + expDate);
                        let difference = Math.abs(lastMonthDate - expDate);
                        if(difference <= 6){
                            let year = new Date(value[4]).getFullYear();
                            let month = getCustomDateforAll(value[4]).month;
                            let Expiry = value[4];

                            let futMapKey = symbol+'_NSECD'+'_'+month+year;
                            if(futCDExpDictionary1.has(futMapKey)){
                                let savedExpArr = futCDExpDictionary1.get(futMapKey);
                                savedExpArr.push(Expiry);
                                futCDExpDictionary1.set(futMapKey, savedExpArr);
                            }
                            else{
                                futCDExpDictionary1.set(futMapKey, [Expiry]);
                            }
                        }
                    }
                }
            })
            //Sorting each List of futCDExpDictionary1 Expiry Date by descending order
            futCDExpDictionary1.forEach(expArr => {
                expArr.sort((expA, expB)=>new Date(expB) - new Date(expA));
                // if(env != 'prod') console.log(expArr);
            });
            // loop1
            // to update futFOExpDictionary,futCDExpDictionary2
            stockMap.forEach((value,key) => {
                if(value[0]){
                    let keyArr = key.split('_');
                    const exchange = keyArr[0];
                    const token = +keyArr[1];
                    const symbol = value[3];
                    let type = value[6]?.replace(/(\r\n|\n|\r)/gm, '');
                    if((type == 'XX') && (exchange == 'NSECD') && (value[2] == 'FUTCUR' || value[2] == 'FUTIRC' || value[2] == 'OPTCUR' || value[2] == 'OPTIRC')){
                        let year = new Date(value[4]).getFullYear();
                        let month = getCustomDateforAll(value[4]).month;
                        let currentExpiry = getCustomDateforAll(value[4]).fullDate;

                        let futMapKey = symbol+'_NSECD'+'_'+month+year;
                        if(futCDExpDictionary2.has(futMapKey)){
                            let savedExpiryArr = futCDExpDictionary1.get(futMapKey);
                            savedExpiryArr.forEach(exp => {
                                futCDExpDictionary2.set(futMapKey, getCustomDateforAll(exp).fullDate);
                            });
                        }
                        else{
                            futCDExpDictionary2.set(futMapKey, currentExpiry);
                        }
                    }

                    /*if((type == 'XX') && (exchange == 'NSEFO')){
                        let year = new Date(value[4]).getFullYear();
                        let month = getCustomDateforAll(value[4]).month;
                        let currentExpiry = getCustomDateforAll(value[4]).fullDate;

                        let futMapKey = symbol+'_'+month+year;
                        if(futFOExpDictionary.has(futMapKey)){
                            let savedExpiry = futFOExpDictionary.get(futMapKey);
                            if(currentExpiry > savedExpiry){
                                futFOExpDictionary.set(futMapKey, currentExpiry);
                            }
                        }
                        else{
                            futFOExpDictionary.set(futMapKey, currentExpiry);
                        }
                    }*/
                }
            });

            readCDFlag = true;
            if(env != 'prod') console.log(`[CONTRACT ${getLogTime()}] Read Contract NSECD`);
            if(env == 'prod'){
                console.log(`[Read Contract CD] ${contractFileCD}, entries:${stockArr.length}`);
                errLog(`[Read Contract CD] ${contractFileCD}, entries:${stockArr.length}`);
            }
            FileReadDetails['NSECD'].File = contractFileCD
            FileReadDetails['NSECD'].Count = stockArr.length;
            FileReadDetails['NSECD'].LastModified = formatDate(latestDateFO);
        });
    } catch (e) {
        errLog("Error occured in readContractFileNSECD : "+ e);
    }
    
}

function readContractFileNSECM() {
    try {
        let fileUrl;
        let latestDateCM;
        let freezeLimitFileUrl;
        let latestDateQTY;

        fs.readdirSync(contractPathCM).forEach(file => {
            // if (file.endsWith('.txt')){
            if (file.toLowerCase().startsWith('nse_cm_security') && file.endsWith('.csv')){
                // fileUrl = contractPathCM + file;
                let fileState = fs.statSync(contractPathCM + file)
                if(!latestDateCM) {
                    latestDateCM = new Date(fileState.mtime)
                    fileUrl = contractPathCM + file;
                    contractFileCM = file;
                }
                else if(new Date(fileState.mtime) > latestDateCM) {
                    latestDateCM = new Date(fileState.mtime)
                    fileUrl = contractPathCM + file;
                    contractFileCM = file;
                }
            }
            //qtyFreezeLimit file
            if(file.toLowerCase().startsWith('qtyfreeze') && file.endsWith('.csv')){
                // freezeLimitFileUrl = contractPathCM + file;
                let fileState = fs.statSync(contractPathCM + file)
                if(!latestDateQTY) {
                    latestDateQTY = new Date(fileState.mtime)
                    freezeLimitFileUrl = contractPathCM + file;
                    freezeLimitFile = file;
                }
                else if(new Date(fileState.mtime) > latestDateQTY) {
                    latestDateQTY = new Date(fileState.mtime)
                    freezeLimitFileUrl = contractPathCM + file;
                    freezeLimitFile = file;
                }
            }
        });

        if(env != 'prod') {
            console.log(`[FILE ${getLogTime()}] ${contractFileCM}`);
            console.log(`[FILE ${getLogTime()}] ${freezeLimitFile}`);
        }

        fs.readFile(fileUrl, 'utf8', (err, data) => {
            if (err) throw err;
            cashArr = data.split('\n');

            cmEntries.forEach(entry => {
                cashArr.push(entry);
            });
            cmEntries.forEach(entry => {
                let nsecmEntries = entry.split('|');
                if(nsecmEntries[10] == 'NSE') cashArr.push(entry.replaceAll('|',','));
            });
            let exchange = 'NSE';
            cashArr.forEach(row => {
                const rowArrAll = row.split(',').map(e=>e.trim());
                let rowArr;
                if(rowArrAll.length > 1){
                    rowArr = rowArrAll;
                    if (isNaN(rowArr[0])) return;
                    if(+rowArr[0] >= 0 && !NSE_ALLOWED_SERIES.has(rowArr[2].toUpperCase())) return;
                                    
                    // if((rowArr[10] == 'NSE') && (rowArr[8] == 'EQ')){ // only EQ series is taken into consideration
                    //if((exchange == 'NSE') && (rowArr[2] != 'BL')  && (rowArr[2] != 'IN')){ // enabled for all series except BL and IN series
                        //storing to allMap
                        //allMap.set('NSE_'+rowArr[0], [...rowArr]);
                        allMap.set('NSE_'+rowArr[0]);
                        excgTokenOrSymbolNameMap.set('NSECM_'+rowArr[0], rowArr);
                    
                        stockObj['NSE_'+rowArr[0]]={
                            nType:'NSE',
                            token:rowArr[0],
                            option : '',
                            expiry:'',
                            name:rowArr[1],
                            fname:rowArr[3],
                            SRS: rowArr[2],
                            strike :'',
                            lotSize:rowArr[5],
                            multiplier:'',
                            MaxTradeQty:rowArr[33]
                        }
                    //}

                        if(rowArrAll[2] == 'EQ') {
                            cmSymbols['NSE_'+rowArr[1]] = {'token': rowArr[0], 'fullName': rowArr[3], 'Exchange': 'NSEFO'};
                        } 
    
                        exchange = 'NSECM';
                    
                }if(rowArrAll[0] < 0  && rowArrAll.length > 1){
                    // storing indexes from cmEntries to allMap
                     rowArr = rowArrAll;
                    const indexEqScriptFullName = rowArr[15] || rowArr[2];
                    if(!NSE_ALLOWED_SERIES.has(rowArr[8])) return;
                    //if((exchange == 'NSE') && rowArr[8]=='EQ'){
                        // allMap.set('NSE_'+rowArr[0], [...rowArr]);
                        allMap.set('NSE_'+rowArr[0]);
                        excgTokenOrSymbolNameMap.set('NSECM_'+(rowArr[2]).toUpperCase(), rowArr);
                   
                        stockObj['NSE_'+rowArr[0]]={
                            nType:'NSE',
                            token:rowArr[0],
                            option : '',
                            expiry:'',
                            name:rowArr[1],
                            fname:rowArr[2],
                            SRS: rowArr[8],
                            strike: '',
                            lotSize:rowArr[5],
                            multiplier:'',

                        }

                        if(rowArrAll[8] == 'EQ') {
                            cmSymbols['NSE_'+rowArr[1]] = {'token': rowArr[0], 'fullName': rowArr[2], 'eqScriptFullName': indexEqScriptFullName, 'Exchange': 'NSEFO'};
                        } 
                   // }
                }
            });
            readCMFlag = true;
            if(env != 'prod') console.log(`[CONTRACT ${getLogTime()}] Read Contract NSECM`);
            if(env == 'prod'){
                console.log(`[Read Contract CM] ${contractFileCM}, entries:${cashArr.length}`);
                errLog(`[Read Contract CM] ${contractFileCM}, entries:${cashArr.length}`);
            }
            FileReadDetails['NSECM'].File = contractFileCM
            FileReadDetails['NSECM'].Count = cashArr.length;
            FileReadDetails['NSECM'].LastModified = formatDate(latestDateCM);
        
        });
        
        fs.readFile(freezeLimitFileUrl, 'utf8', (err, data) => {
            if (err) throw err;
            freezeLimitArr = data.split('\n');
            freezeLimitArr.forEach(row => {
                const rowArr = row.split(',').map(e=>e.trim());

                if (!rowArr[0] || isNaN(rowArr[0])) return;               
                rowArr.splice(0,1) //removing sr no
                freezeLimitObj[rowArr[0]] = [...rowArr];

            });
            let tempFreezeObj = {};
            ocSymbols.forEach(symbol => {
                tempFreezeObj[symbol] = freezeLimitObj[symbol];
            })
            freezeLimitObj = JSON.parse(JSON.stringify(tempFreezeObj));
            if(env != 'prod') console.log(`[FREEZE LIMIT ${getLogTime()}]`);
            if(env == 'prod'){
                console.log(`[Read FREEZE LIMIT] ${freezeLimitFile}, entries:${Object.keys(freezeLimitObj).length}`);
                errLog(`[Read FREEZE LIMIT] ${freezeLimitFile}, entries:${Object.keys(freezeLimitObj).length}`);
            }
            // if(env != 'prod') console.log(freezeLimitObj)
        });
    } catch (e) {
        errLog("Error occured in readContractFileNSECM : "+ e);
    }
    
}

let monthObj={
    "1":'JAN',
    "2":'FEB',
    "3":'MAR',
    "4":'APR',
    "5":'MAY',
    "6":'JUN',
    "7":'JUL',
    "8":'AUG',
    "9":'SEP',
    "10":'OCT',
    "11":'NOV',
    "12":'DEC',
}

function readContractFileBSEFO() {
    try {
        let fileUrl;
        let latestDateFO;

        fs.readdirSync(contractPathBSEFO).forEach(file => {
            // if (file.endsWith('.txt')){
            if (file.toLowerCase().startsWith('bse_eqd_contract') && file.endsWith('.csv')){
                // fileUrl = contractPathBSEFO + file;
                let fileState = fs.statSync(contractPathBSEFO + file)
                //console.log(fileState);
                if(!latestDateFO) {
                    latestDateFO = new Date(fileState.mtime)
                    fileUrl = contractPathBSEFO + file;
                    contractFileBSEFO = file;
                }
                else if(new Date(fileState.mtime) > latestDateFO) {
                    latestDateFO = new Date(fileState.mtime)
                    fileUrl = contractPathBSEFO + file;
                    contractFileBSEFO = file;
                } 
            }
        });

        if(env != 'prod') console.log(`[FILE ${getLogTime()}] ${contractFileBSEFO}`);

        fs.readFile(fileUrl, 'utf8', (err, data) => {
            if (err) throw err;
            stockArr = data.split('\n');
             //#region Product to trade logic update: atleast one of the option scrip must be tradable
            const prtdToTradeObj = {}
            stockArr.forEach((row, index) => {
                const rowArr = row.split(',');
                if (isNaN(rowArr[0])) return;
                let expiry;
                const option = rowArr[6]?.replace(/(\r\n|\n|\r)/gm, '');
                if(rowArr[4]){
                    expiry= new Date((+rowArr[4]+315532800)*1000); // to convert from unix
                    let expiryUnix;
                    expiryUnix = new Date(expiry.setHours(23,50,0))
                    let m = new Date(expiryUnix);
                    let dd; let mm ;
                    mm = m.getMonth()+1;
                    let month = monthObj[mm];
                    if(m.getDate() <= 9){ dd = '0'+ m.getDate() }else{ dd = m.getDate()}
                    if(mm <= 9){ mm = '0'+ mm }else{ mm = mm}
                    let yyyy = (m.getFullYear())
                    let yy = (m.getFullYear()).toString().substring(2);
                    let updatedRow = dd+month+yy;
                    const currDate =  new Date();
                    currDate.setHours(0,0,0,0)
                    if(currDate>expiry) return;
                    if(option != 'CE' && option != 'PE') return;
                    const strike = rowArr[5]
                    const prtdToTrade = rowArr[7]
                    if(!prtdToTradeObj[`${rowArr[3]}_${updatedRow}_${strike}`]){
                        prtdToTradeObj[`${rowArr[3]}_${updatedRow}_${strike}`] = {}
                    }
                    prtdToTradeObj[`${rowArr[3]}_${updatedRow}_${strike}`][option] = prtdToTrade                         
                }
            })
            //#endregion
            stockArr.forEach((row, index) => {
                const rowArr = row.split(',').map(e=>e.trim());
                //if(rowArr[7] != 0 && rowArr[7] != '') return //PrtdToTrade check
                //console.log(rowArr[0]);
                if(rowArr.length > 1){
                    //console.log('value: '+rowArr[0])
                    rowArr[5] = rowArr[5].replace( rowArr[5] ,rowArr[5]/100);
                    if (isNaN(rowArr[0])) return;
                    const option = rowArr[6]?.replace(/(\r\n|\n|\r)/gm, ''); 
                    let updatedRow;
                if(rowArr[4]){
                    let newExpDate = rowArr[4].split('-');
                    let dd = newExpDate[0] ; let mm = newExpDate[1] ; let yy = newExpDate[2].substring(2);
                    updatedRow = dd+mm+yy;
                    rowArr[4] = rowArr[4].replace( rowArr[4] ,updatedRow);
                    
                    const expiry= new Date(dd + '-' + mm + '-' + yy + ' 23:50:00')
                    const currDate =  new Date();
                    //currDate.setHours(0,0,0,0)

                    if(currDate>expiry) return;
                }
                
                        const exchg = 'BSE';
                        // if(env != 'prod') console.log(exchg, option);
                        //console.log(option);
                        if (option == 'CE') {
                            const rowArrNext = stockArr[index + 1].split(',');
                            stockMap.set('BSEFO_'+rowArr[0], [...rowArr, rowArrNext[0]]);
                        } else if (option == 'PE') {
                            const rowArrPrev = stockArr[index - 1].split(',');
                            stockMap.set('BSEFO_'+rowArr[0], [...rowArr, rowArrPrev[0]]);
                        } else {
                            stockMap.set('BSEFO_'+rowArr[0], [...rowArr]);
                        }
    
                        //storing to allMap
                        // allMap.set('BFO_'+rowArr[0], [...rowArr]);
                        allMap.set('BFO_'+rowArr[0]);
                        stockObj['BFO_'+rowArr[0]]={
                            nType:'BFO',
                            token:rowArr[0],
                            option:rowArr[6],
                            expiry:rowArr[4],
                            name:rowArr[3],
                            strike:rowArr[5],
                            lotSize:rowArr[9],
                            multiplier:rowArr[71],
                            MaxTradeQty:rowArr[40]
                        }
                        exchange = 'BSEFO';
                      
                    if (rowArr[6] && rowArr[6]?.replace(/(\r\n|\n|\r)/gm, '') == 'CE' || rowArr[6]?.replace(/(\r\n|\n|\r)/gm, '') == 'PE') {
                        // 'SYMBOL': ['...|...', '...|...']
                        // updating the product to trade logic: at least one of them should be tradable
                        const strike = (rowArr[5] * 100).toFixed(0)
                        if( prtdToTradeObj[`${rowArr[3]}_${updatedRow}_${strike}`] && +prtdToTradeObj[`${rowArr[3]}_${updatedRow}_${strike}`].CE == 1 && +prtdToTradeObj[`${rowArr[3]}_${updatedRow}_${strike}`].PE == 1) return;
                        if (stockSymbolsMap.has('BSEFO_'+rowArr[3])) {
                            const value = new Set([...stockSymbolsMap.get('BSEFO_'+rowArr[3]), rowArr]);
                            stockSymbolsMap.set('BSEFO_'+rowArr[3], [...value]);
                        } else {
                            stockSymbolsMap.set('BSEFO_'+rowArr[3], [rowArr]);
                        }
                        let tradeObj = {
                            nType:'BFO',
                            token:rowArr[0],
                            option : rowArr[6],
                            expiry:rowArr[4],
                            name:rowArr[3],
                            strike:rowArr[5],
                            lotSize:rowArr[9],
                            multiplier:rowArr[71],
                            MaxTradeQty:rowArr[40]
                        }

                        if(ocSymbols.includes(rowArr[3])){
                            if (ocStockSymbolsObj[rowArr[3]]) {
                                // if(!ocStockSymbolsObj[rowArr[1]].includes(rowArr)){
                                //     ocStockSymbolsObj[rowArr[1]].push(rowArr)
                                // }
                                if(!ocStockSymbolsObj[rowArr[3]][rowArr[4]]){
                                    ocStockSymbolsObj[rowArr[3]][rowArr[4]] = [];
                                }
                                ocStockSymbolsObj[rowArr[3]][rowArr[4]].push(tradeObj)
                            } else {
                                ocStockSymbolsObj[rowArr[3]] = {}
                                ocStockSymbolsObj[rowArr[3]][rowArr[4]] = [tradeObj]
                            }
                        }
    
                        if (rowArr[6]) {
                            //     const dt= new Date((+rowArr[4]+315532800)*1000);// to convert from unix
                            // const month = dt.getMonth(dt)+1;
                            // const exp = `${pad(dt.getDate())}-${monthObj[month]}-${dt.getFullYear()}`
                            if (stockExpiryMap.has('BSEFO_'+rowArr[3])) {
                                const value = new Set([...stockExpiryMap.get('BSEFO_'+rowArr[3]), rowArr[4]]);
                                stockExpiryMap.set('BSEFO_'+rowArr[3], [...value]);
                            } else {
                                stockExpiryMap.set('BSEFO_'+rowArr[3], [rowArr[4]]);
                            }
                        }
                    }
                    
                    else if(rowArr[6]?.replace(/(\r\n|\n|\r)/gm, '') == ''){
                        if(futstockSymbolsMap.has('BSEFO_'+rowArr[3])) {
                            const value = new Set([...futstockSymbolsMap.get('BSEFO_'+rowArr[3]), stockObj['BFO_'+rowArr[0]]]);
                            futstockSymbolsMap.set('BSEFO_'+rowArr[3], [...value]);
                        } else {
                            futstockSymbolsMap.set('BSEFO_'+rowArr[3], [stockObj['BFO_'+rowArr[0]]]);
                        }
                    }
                    // if(env != 'prod') console.log(futstockSymbolsMap);
    
                    excgTokenOrSymbolNameMap.set(exchange+'_'+rowArr[0], rowArr);
                }
            });

            // logic for expiryTags in alerts
            // loop0
            //Removed Code Because NO CD FUT LOGIC in BSE
                 
            // loop1
            // to update futFOExpDictionary
            stockMap.forEach((value,key) => {
                if(value[0]){
                    let keyArr = key.split('_');
                    const exchange = keyArr[0];
                    const token = +keyArr[1];
                    const symbol = value[3];
                    let type = value[6]?.replace(/(\r\n|\n|\r)/gm, '');
                
                    //BSE FO future logic
                    if(!value[6]){
                        let year = new Date(value[4]).getFullYear();
                        let dt = new Date(value[4]);
                        let monthNormal = dt.getMonth(dt)+1;
                        let month = monthObj[monthNormal];
                        let m = new Date(value[4]);
                        let dd; let mm ;
                        if(m.getDate() <= 9){ dd = '0'+ m.getDate() }else{ dd = m.getDate()}
                        if((m.getMonth()+1) <= 9){ mm = '0'+ (m.getMonth()+1)}else{ mm = (m.getMonth()+1)}
                        // 28-04-2022 15:40:00
                        let currentExpiry = dd + '-' + mm + '-' + m.getFullYear() + ` ${marketCloseFO}`;

                        //console.log('BSE' +month , 'expiry' , currentExpiry);
                        let futMapKey = symbol+'_BSEFO'+'_'+month+year;
                        if(futFOExpDictionary.has(futMapKey)){
                            let savedExpiry = futFOExpDictionary.get(futMapKey);
                            if(currentExpiry > savedExpiry){
                                futFOExpDictionary.set(futMapKey, currentExpiry);
                            }
                        }
                        else{
                            futFOExpDictionary.set(futMapKey, currentExpiry);
                        }
                    }
                }
            });
            readBSEFOFlag = true
            if(env != 'prod') console.log(`[CONTRACT ${getLogTime()}] Read Contract BSEFO`);
            if(env == 'prod'){
                console.log(`[Read Contract BSEFO] ${contractFileBSEFO}, entries:${stockArr.length}`);
                errLog(`[Read Contract BSEFO] ${contractFileBSEFO}, entries:${stockArr.length}`);
            }
            FileReadDetails['BSEFO'].File = contractFileBSEFO
            FileReadDetails['BSEFO'].Count = stockArr.length;
            FileReadDetails['BSEFO'].LastModified = formatDate(latestDateFO);
        
        });
    } catch (e) {
        errLog("Error occured in readContractFileBSEFO : "+ e);
    }
    
}

function readContractBSECMFile() {
    try {
        let fileUrl;
        let latestDateCM;
        let freezeLimitFileUrl;
        let latestDateQTY;

        fs.readdirSync(contractPathBSECM).forEach(file => {
            // if (file.endsWith('.txt')){
            if (file.toLowerCase().startsWith('bse_eq_scrip') && file.endsWith('.csv')){
                // fileUrl = contractPathBSECM + file;
                let fileState = fs.statSync(contractPathBSECM + file)
                if(!latestDateCM) {
                    latestDateCM = new Date(fileState.mtime)
                    fileUrl = contractPathBSECM + file;
                    contractFileBSECM = file;
                }
                else if(new Date(fileState.mtime) > latestDateCM) {
                    latestDateCM = new Date(fileState.mtime)
                    fileUrl = contractPathBSECM + file;
                    contractFileBSECM = file;
                }
            }

                        //qtyFreezeLimit file
            if(file.toLowerCase().startsWith('qtyfreeze') && file.endsWith('.csv')){
                // freezeLimitFileUrl = contractPathBSECM + file;
                let fileState = fs.statSync(contractPathBSECM + file)
                if(!latestDateQTY) {
                    latestDateQTY = new Date(fileState.mtime)
                    freezeLimitFileUrl = contractPathBSECM + file;
                    freezeLimitFile = file;
                }
                else if(new Date(fileState.mtime) > latestDateQTY) {
                    latestDateQTY = new Date(fileState.mtime)
                    freezeLimitFileUrl = contractPathBSECM + file;
                    freezeLimitFile = file;
                }
            }
        });

        if(env != 'prod') {
            console.log(`[FILE ${getLogTime()}] ${contractFileBSECM}`);
        }

        fs.readFile(fileUrl, 'utf8', (err, data) => {
            if (err) throw err;
            cashArr = data.split('\n');
            cmEntries.forEach(entry => {
                let bsecmEntries = entry.split('|');
                if(bsecmEntries[10] == 'BSE') cashArr.push(entry.replaceAll('|',','));
            });

            cashArr.forEach(row => {
                const rowArr = row.split(',').map(e=>e.trim());
                if (isNaN(rowArr[0])) return;
                if(!rowArr[1] || rowArr[1].includes('#')) return;

                if(rowArr.length > 1){
                // storing indexes from cmEntries to allMap
                if(rowArr[0] < 0){
                    const indexEqScriptFullName = rowArr[15] || rowArr[2];
                    if(!isAllowedBseSeries(rowArr[8], rowArr[1])) return;
                    // allMap.set('BSE_'+rowArr[0], [...rowArr]);
                    allMap.set('BSE_'+rowArr[0]);
                    excgTokenOrSymbolNameMap.set('BSECM_'+(rowArr[2]).toUpperCase(), rowArr);
                    stockObj['BSE_'+rowArr[0]]={
                        nType:'BSE',
                        token:rowArr[0],
                        option:rowArr[7],
                        expiry:'',
                        name:rowArr[1],
                        fname:rowArr[2],
                        strike:'',
                        lotSize:rowArr[5],
                        multiplier: '',
                        MaxTradeQty:rowArr[33],
                        SRS:rowArr[8]
                    }

                    if(ocSymbols.includes(rowArr[1]) && rowArr[8] == 'EQ') {
                            cmSymbols['BSE_'+rowArr[1]] = {'token': rowArr[0], 'fullName': rowArr[2], 'eqScriptFullName': indexEqScriptFullName, 'Exchange': 'BSEFO'};  
                    }
                }
                else{
                    if(!isAllowedBseSeries(rowArr[2], rowArr[1])) return;
                    allMap.set('BSE_'+rowArr[0]);
                    excgTokenOrSymbolNameMap.set('BSECM_'+rowArr[0], rowArr);
                    
                    exchange = 'BSECM';
                    stockObj['BSE_'+rowArr[0]]={
                        nType:'BSE',
                        token:rowArr[0],
                        option:rowArr[7],
                        expiry:'',
                        name:rowArr[1],
                        fname:rowArr[3],
                        strike:'',
                        lotSize:rowArr[5],
                        SRS:rowArr[2]
                    }
                }
            }
            });
            readBSECMFlag = true;
            if(env != 'prod') console.log(`[CONTRACT ${getLogTime()}] Read Contract BSECM`);
            if(env == 'prod'){
                console.log(`[Read Contract BSE CM] ${contractFileBSECM}, entries:${cashArr.length}`);
                errLog(`[Read Contract BSE CM] ${contractFileBSECM}, entries:${cashArr.length}`);
            }
            FileReadDetails['BSECM'].File = contractFileBSECM
            FileReadDetails['BSECM'].Count = cashArr.length;
            FileReadDetails['BSECM'].LastModified = formatDate(latestDateCM);
         
        });
        
        fs.readFile(freezeLimitFileUrl, 'utf8', (err, data) => {
            if (err) throw err;
            freezeLimitArr = data.split('\n');
            freezeLimitArr.forEach(row => {
                const rowArr = row.split(',').map(e=>e.trim());

                if (!rowArr[0] || isNaN(rowArr[0])) return;               
                rowArr.splice(0,1) //removing sr no
                freezeLimitObj[rowArr[0]] = [...rowArr];

            });
            let tempFreezeObj = {};
            ocSymbols.forEach(symbol => {
                tempFreezeObj[symbol] = freezeLimitObj[symbol];
            })
            freezeLimitObj = JSON.parse(JSON.stringify(tempFreezeObj));
            if(env != 'prod') console.log(`[FREEZE LIMIT ${getLogTime()}]`);
            if(env == 'prod'){
                console.log(`[Read FREEZE LIMIT] ${freezeLimitFile}, entries:${Object.keys(freezeLimitObj).length}`);
                errLog(`[Read FREEZE LIMIT] ${freezeLimitFile}, entries:${Object.keys(freezeLimitObj).length}`);
            }
            // if(env != 'prod') console.log(freezeLimitObj)
        });
    } catch (e) {
        errLog("Error occured in readContractBSECMFile : "+ e);
    }
    
}
/**
 * @description - Calculates the MCX contract's full-lot multiplier and
 * per-unit P&L multiplier from the raw contract-row metadata.
 *
 * Contract fields used:
 * - [20]: lot size
 * - [83] / [84]: general numerator and denominator
 * - [85] / [86]: price numerator and denominator
 *
 * The per-unit multiplier is used because position quantities are
 * represented in units rather than full lots.
 *
 * @param {Array<string|number>} contract - Raw MCX contract row.
 * @returns {{lotMultiplier: number, pnlMultiplier: number}|{}} The calculated
 * multipliers, or an empty object when required values are nonnumeric or
 * the lot size or conversion denominators are zero.
 */

function getMCXContractMultipliers(contract) {
  try {
    const lotSize = Number(contract?.[20]);
    const generalNumerator = Number(contract?.[83]);
    const generalDenominator = Number(contract?.[84]);
    const priceNumerator = Number(contract?.[85]);
    const priceDenominator = Number(contract?.[86]);

    if (
      ![
        lotSize,
        generalNumerator,
        generalDenominator,
        priceNumerator,
        priceDenominator,
      ].every(Number.isFinite) ||
      lotSize === 0 ||
      generalDenominator === 0 ||
      priceDenominator === 0
    ) {
      return {};
    }

    const lotMultiplier =
      lotSize *
      (generalNumerator / generalDenominator) *
      (priceNumerator / priceDenominator);

    return {
      lotMultiplier,
      pnlMultiplier: lotMultiplier / lotSize,
    };
  } catch (error) {
    errLog("Error occured in getMCXContractMultipliers : " + error);
    return {};
  }
}

function readContractFileMCX() {
    try {
        let fileUrl;
        let latestDateFO;

        fs.readdirSync(contractPathMCX).forEach(file => {
            // if (file.endsWith('.txt')){
            if (file.toLowerCase().startsWith('mcxscrips') && file.endsWith('.bcp')){
                // fileUrl = contractPathFO + file;
                let fileState = fs.statSync(contractPathMCX + file)
                if(!latestDateFO) {
                    latestDateFO = new Date(fileState.mtime)
                    fileUrl = contractPathMCX + file;
                    contractFileMCX = file;
                }
                else if(new Date(fileState.mtime) > latestDateFO) {
                    latestDateFO = new Date(fileState.mtime)
                    fileUrl = contractPathMCX + file;
                    contractFileMCX = file;
                } 
            }
        });

        if(env != 'prod') console.log(`[FILE ${getLogTime()}] ${contractFileMCX}`);

        fs.readFile(fileUrl, 'utf8', (err, data) => {
            if (err) throw err;
            stockArr = data.split('\n');
            
            stockArr.forEach((row, index) => {
                const rowArrAll = row.split(',');


                if(rowArrAll.length > 1){
                    const rowArr = rowArrAll;
                    rowArr[53] = rowArr[53].replace(rowArr[53] ,rowArr[53].trim());
                    rowArr[6] = rowArr[6].replace(rowArr[6] , rowArr[6].trim());
                    //console.log(rowArr[54]);
                    rowArr[55] = rowArr[55].replace( rowArr[55] ,rowArr[55]/100);
                    if (isNaN(rowArr[0])) return;
                    let expiryUnix;
                     let expiry;
                    const option = rowArr[56]?.replace(/(\r\n|\n|\r)/gm, '');
                    if(rowArr[54]){
                        //const expiry= new Date(rowArr[4])
                        expiryUnix= new Date((+rowArr[54]-getTimeZoneOffset())*1000); // to convert from mcx unix
                        expiryUnix = new Date(expiryUnix.setHours(23,50,0))
                        let m = new Date(expiryUnix);
                        let dd; let mm ;
                        mm = m.getMonth()+1;
                        let month = monthObj[mm];
                        if(m.getDate() <= 9){ dd = '0'+ m.getDate() }else{ dd = m.getDate()}
                        if(mm <= 9){ mm = '0'+ mm }else{ mm = mm}
                        let yyyy = (m.getFullYear())
                        let yy = (m.getFullYear()).toString().substring(2);
                        let updatedRow = dd+month+yy;
                        expiry = dd+month+yy;
                        //console.log(updatedRow)
                        //console.log(dd+ '-' +mm+ '-' + yyyy);
        
                        rowArr[54] = rowArr[54].replace( rowArr[54] ,updatedRow);
                        const currDate =  new Date();
                        //currDate.setHours(0,0,0,0)
                        //console.log(expiryUnix);
                        //console.log(currDate);
                        if(currDate>expiryUnix) return;
                    }
                    // let testing = [];
                    // let strikePriceCE ; let strikePricePE;
                    // if(option == 'CE') strikePriceCE = rowArrAll[55];
                    // if(option == 'PE') strikePricePE = rowArrAll[55]; 
                    
                    // if(strikePriceCE == strikePricePE){
                    // testing.push(rowArrAll[55]);
                    // console.log(testing);
                    // }

                    //const exchg = 'MCX-CM'//rowArr[10];  
                    //if(exchg == "MCX-CM"){
                        // if(env != 'prod') console.log(exchg, option);
                        if (option == 'CE') {
                            const rowArrNext = stockArr[index + 1].split(',');
                            stockMap.set('MCX_'+rowArr[5], [...rowArr, rowArrNext[5]]);
                        } else if (option == 'PE') {
                            if(index == 0) {index = 1;}else{index = index;}                                
                            const rowArrPrev = stockArr[index-1].split(',');
                            stockMap.set('MCX_'+rowArr[5], [...rowArr, rowArrPrev[5]]);
                        }else {
                            stockMap.set('MCX_'+rowArr[5], [...rowArr]);
                        }

                        const { lotMultiplier, pnlMultiplier } = getMCXContractMultipliers(rowArr);

                        allMap.set('MCX_'+rowArr[5]);
                        stockObj['MCX_'+rowArr[5]]={
                            nType:'MCX',
                            token:rowArr[5],
                            option : rowArr[56],
                            expiry:rowArr[54],
                            name:rowArr[6],
                            fname:rowArr[22].trim(),
                            strike:rowArr[55],
                            lotSize:rowArr[20],
                            multiplier:lotMultiplier,
                            pnlMultiplier,
                            MaxTradeQty:rowArr[71] * +rowArr[20] // 71th index is the lots and 20 is the lot size, so multiplying both to get the max trade quantity
                        }
                        exchange = 'MCX';    
                    //}
    
                    if (rowArr[56] && rowArr[56]?.replace(/(\r\n|\n|\r)/gm, '') !== 'XX') {
                        // 'SYMBOL': ['...|...', '...|...']
                        if (stockSymbolsMap.has('MCX_'+rowArr[6])) {
                            const value = new Set([...stockSymbolsMap.get('MCX_'+rowArr[6]), rowArr]);
                            stockSymbolsMap.set('MCX_'+rowArr[6], [...value]);
                        } else {
                            stockSymbolsMap.set('MCX_'+rowArr[6], [rowArr]);
                        }
                     
                        if(ocSymbols.includes(rowArr[6])){
                            let tradeObj = {
                                nType:'MCX',
                                token:rowArr[5],
                                option : rowArr[56],
                                expiry:rowArr[54],
                                name:rowArr[6],
                                strike:rowArr[55],
                                lotSize:rowArr[20],
                                multiplier:stockObj['MCX_'+rowArr[5]].multiplier,
                                pnlMultiplier:stockObj['MCX_'+rowArr[5]].pnlMultiplier,
                                MaxTradeQty:rowArr[71] * +rowArr[20] // 71th index is the lots and 20 is the lot size, so multiplying both to get the max trade quantity

                            }
                            if (ocStockSymbolsObj[rowArr[6]]) {
                                // if(!ocStockSymbolsObj[rowArr[1]].includes(rowArr)){
                                //     ocStockSymbolsObj[rowArr[1]].push(rowArr)
                                // }
                                if(!ocStockSymbolsObj[rowArr[6]][rowArr[54]]){
                                    ocStockSymbolsObj[rowArr[6]][rowArr[54]] = [];
                                }
                
                                ocStockSymbolsObj[rowArr[6]][rowArr[54]].push(tradeObj)
                            } else {
                                ocStockSymbolsObj[rowArr[6]] = {}
                                ocStockSymbolsObj[rowArr[6]][rowArr[54]] = [tradeObj]
                            }
                        }
    
                        if (rowArr[56]) {
                            if (stockExpiryMap.has('MCX_'+rowArr[6])) {
                                const value = new Set([...stockExpiryMap.get('MCX_'+rowArr[6]), rowArr[54]]);
                                stockExpiryMap.set('MCX_'+rowArr[6], [...value]);
                            } else {
                                stockExpiryMap.set('MCX_'+rowArr[6], [rowArr[54]]);
                            }
                        }
                    }
                    // 10-11-2022 parth
                    else if(rowArr[56]?.replace(/(\r\n|\n|\r)/gm, '') == 'XX'){

                        if(futstockSymbolsMap.has('MCX_'+rowArr[6])) {
                            const value = new Set([...futstockSymbolsMap.get('MCX_'+rowArr[6]), stockObj['MCX_'+rowArr[5]]]);
                            futstockSymbolsMap.set('MCX_'+rowArr[6], [...value]);
                        } else {
                            futstockSymbolsMap.set('MCX_'+rowArr[6], [stockObj['MCX_'+rowArr[5]]]);
                        }
                    }
                    // if(env != 'prod') console.log(futstockSymbolsMap);
    
                    excgTokenOrSymbolNameMap.set(exchange+'_'+rowArr[5], rowArr);
    
                }
            });

            // logic for expiryTags in alerts
            // loop0
            // to update futMCXExpDictionary1
            /*stockMap.forEach((value, key) => {
                if(value[0]){
                    let keyArr = key.split('_');
                    const exchange = keyArr[0];
                    const token = +keyArr[1];
                    const symbol = value[6];
                    let type = value[56]?.replace(/(\r\n|\n|\r)/gm, '');

                    if((type == 'XX') && (exchange == 'MCX')){
                        let tempMon = new Date(value[54]).getMonth() + 1;
                        let tempYear = new Date(value[54]).getFullYear();
                        let lastMonthDate = new Date(tempYear, tempMon, 0).getDate();
                        let expDate = new Date(value[54]).getDate();

                        //console.log('lastmonth: ' +lastMonthDate);
                        //console.log('expDate: ' + expDate);
                        let difference = Math.abs(lastMonthDate - expDate);
                        if(difference <= 6){
                            let year = new Date(value[54]).getFullYear();
                            let month = getCustomDateforAll(value[54]).month;
                            let Expiry = value[54];

                            let futMapKey = symbol+'_'+month+year;
                            if(futMCXExpDictionary1.has(futMapKey)){
                                let savedExpArr = futMCXExpDictionary1.get(futMapKey);
                                savedExpArr.push(Expiry);
                                futMCXExpDictionary1.set(futMapKey, savedExpArr);
                            }
                            else{
                                futMCXExpDictionary1.set(futMapKey, [Expiry]);
                            }
                        }
                    }
                }
            })
            //Sorting each List of futCDExpDictionary1 Expiry Date by descending order
            futMCXExpDictionary1.forEach(expArr => {
                expArr.sort((expA, expB)=>new Date(expB) - new Date(expA));
                // if(env != 'prod') console.log(expArr);
            });*/
            // loop1
            // to update futMCXExpDictionary,
            stockMap.forEach((value,key) => {
                if(value[0]){
                    let keyArr = key.split('_');
                    const exchange = keyArr[0];
                    const token = +keyArr[1];
                    const symbol = value[6];
                    let type = value[56]?.replace(/(\r\n|\n|\r)/gm, '');

                    if((type == 'XX') && (exchange == 'MCX')){
                        let year = new Date(value[54]).getFullYear();
                        let month = getCustomDateforAll(value[54]).month;
                        let currentExpiry = getCustomDateforAll(value[54]).fullDate;
                         
                        let futMapKey = symbol+'_MCX_'+month+year;
                        if(futMCXExpDictionary.has(futMapKey)){
                            let savedExpiry = futMCXExpDictionary.get(futMapKey);
                            if(currentExpiry > savedExpiry){
                                futMCXExpDictionary.set(futMapKey, currentExpiry);
                            }
                        }
                        else{
                            futMCXExpDictionary.set(futMapKey, currentExpiry);
                        }
                    }
                }
            });

            readMCXFlag = true;
            if(env != 'prod') console.log(`[CONTRACT ${getLogTime()}] Read Contract MCX`);
            if(env == 'prod'){
                console.log(`[Read Contract MCX] ${contractFileMCX}, entries:${stockMap.size}`);
                errLog(`[Read Contract MCX] ${contractFileMCX}, entries:${stockMap.size}`);
            }

            FileReadDetails['MCX'].File = contractFileMCX
            FileReadDetails['MCX'].Count = stockArr.length;
            FileReadDetails['MCX'].LastModified = formatDate(latestDateFO);
            //#region creating cmSymbols for symbols that are present in SB_symbolsForMCXarr for MCX using its nearest expiry future contract 
            futstockSymbolsMap.forEach((value,key) => {
                const arr = key.split('_');
                const exchange = arr[0];
                const symbol = arr[1];
                if(exchange === 'MCX' && (SB_symbolsForMCX === "*" || SB_symbolsForMCXarr.includes(symbol))){
                    const nearestExpContract = value.sort((a,b) => new Date(a.expiry) - new Date(b.expiry))[0];
                    cmSymbols['MCX_' + nearestExpContract.name] = {'token': nearestExpContract.token, 'fullName': nearestExpContract.fname, 'Exchange': 'MCX' , 'Expiry': nearestExpContract.expiry};
                }
            }); 
            //#endregion
        });
    } catch (e) {
        errLog("Error occured in readContractFileMCX : "+ e);
    }
    
}
// Read Ucc Function 

function readUCCFile() {
    try {
        let fileUrl;
        let latestDateUCC;
        fs.readdirSync(contractPathUCC).forEach(file => {
            if (file.toLowerCase().startsWith('alloweducc') && file.endsWith('.txt')){
                let fileState = fs.statSync(contractPathUCC + file)
                if(!latestDateUCC){
                    latestDateUCC = new Date(fileState.mtime)
                    fileUrl = contractPathUCC + file;
                    fileUCC = file
                }
                else if(new Date(fileState.mtime) > latestDateUCC){
                    latestDateUCC = new Date(fileState.mtime)
                    fileUrl = contractPathUCC + file;
                    fileUCC = file
                } 
            }
        });
        if(env != 'prod') console.log(`[FILE ${getLogTime()}] ${fileUCC}`);
    
        fs.readFile(fileUrl, 'utf8', (err, data) => {
            if (err) throw err;
            let uccFileArr = data.split('\n');
    
            uccFileArr.forEach(row => {

                const rowArr = row.split(',').map(e=>e.trim());
                // uccArr.push(rowArr);
                uccArr = rowArr;
                // const combinedArr = [...rowArr];
                // console.log('combinedArr:',combinedArr);

            // if (env === "dev") console.log("UCC List: ", combinedArr); 
                // if(env == "dev") console.log("UCC List: ",rowArr);
            });
            // console.log(uccArr);
    
            if(env != 'prod') console.log(`[CONTRACT ${getLogTime()}] Read Contract UCC`);
            if(env == 'prod'){
                console.log(`[Read UCC] ${fileUCC}, entries:${uccArr.length}`);
                errLog(`[Read UCC] ${fileUCC}, entries:${uccArr.length}`);
            }
            FileReadDetails['UCC'].File = fileUCC
            FileReadDetails['UCC'].Count = uccArr.length;
            FileReadDetails['UCC'].LastModified = formatDate(latestDateUCC);
        
        });
    } catch (error) {
        errLog("Error occured in readUCCFile : "+ error);
    }
}
readUCCFile()

// dayoffpath

function readDayOffFile() {
    try {
        let fileUrl;
        let latestDateDayOff;
    
        fs.readdirSync(dayOffPath).forEach(file => {
            if (file.toLowerCase().startsWith('dayoffs') && file.endsWith('.csv')){

                let fileState = fs.statSync(dayOffPath + file)
                if(!latestDateDayOff) {
                    latestDateDayOff = new Date(fileState.mtime)
                    fileUrl = dayOffPath + file;
                    fileDayoff = file;
                }
                else if(new Date(fileState.mtime) > latestDateDayOff) {
                    latestDateDayOff = new Date(fileState.mtime)
                    fileUrl = dayOffPath + file;
                    fileDayoff = file;
                }
            }
        });
        
        if(env != 'prod') console.log(`[FILE ${getLogTime()}] ${fileDayoff}`);
        
        fs.readFile(fileUrl, 'utf8', (err, data) => {
            if (err) throw err;
            dayOffsArr = data.split('\n');
            dayOffsArr.forEach((d,i) =>{
                dayOffsArr[i] = d?.trim()
            })
            // dayOffFile.forEach(row => {

            //     const rowArr = row.split(',').map(e=>e.trim());
            //     dayoffsArr = rowArr;
                
            // });
    
            if(env != 'prod') console.log(`[DAYOFFF ${getLogTime()}] Read DAYOFFF FILE`);
            if(env == 'prod'){
                console.log(`[Read DAYOFFF] ${fileDayoff}, entries:${dayOffsArr.length}`);
                errLog(`[Read DAYOFFF] ${fileDayoff}, entries:${dayOffsArr.length}`);
            }
            FileReadDetails['DAYOFF'].File = fileDayoff
            FileReadDetails['DAYOFF'].Count = dayOffsArr.length;
            FileReadDetails['DAYOFF'].LastModified = formatDate(latestDateDayOff);
        });
    } catch (error) {
        errLog("Error occured in readDayOffFile : "+ error);
    }
}

readDayOffFile();


let wlExitGif, wlStraddleGif, wlPriceGif;
let globalGifArray = {};
// commenting waitlist gif read fuction, since it's discarded now
// function readGifFiles() {
//     try {
//         fs.readdirSync(gifPathJson).forEach(file => {
//             if (file.endsWith('.json')) {
//                 let filePath = `${gifPathJson}/${file}`;
//                 let fileData = fs.readFileSync(filePath, 'utf8');
//                 let jsonData = JSON.parse(fileData);

//                 if (file === 'exit.json') {
//                     wlExitGif = jsonData;
//                 } else if (file === 'Straddle.json') {
//                     wlStraddleGif = jsonData;
//                 } else if (file === 'price.json') {
//                     wlPriceGif = jsonData;
//                 }
//             }
//         });

//         globalGifArray = {exit: wlExitGif, straddle: wlStraddleGif, price: wlPriceGif};
//         // if (env != 'prod') console.log(`[GLOBAL ARRAY] ${JSON.stringify(globalGifArray)}`);

//     } catch (error) {
//         errLog("Error occurred in readGifFiles: " + error);
//     }
// }
// readGifFiles()

// Utils
async function makeRequest(url, header) {
    let data = '';
    try {
        const response = await fetch(url, {
            method: 'GET',
            headers: {
                'Content-Type': 'application/json', 
                'Access-Control-Allow-Origin': '*',
                ...header
            }
        });
    
        if(env != 'prod') console.log("Response status : "+ response.status + ", URL : "+ url)
    
        if(response.status == 200){
            data = await response.json();
            // if(env != 'prod') console.log(url, JSON.stringify(data);
            return data;
        }
        else if (response.status == 500) {
            data = {
                Message: 'Response status: '+response.status,
            }
            return data;
        }
        else{
            data = await response.json();
            errLog("Invalid response from makeRequest URL: "+ url +", response status: "+response.status+", Response : "+ JSON.stringify(data));
            return data;
        }
    } catch (e) {
        if(env != 'prod') console.log(e);
        errLog("Error occured in makeRequest : "+ e +", URL:"+ url + ", Response : "+ JSON.stringify(data));
    }
    

}

async function makeRequestWithParams(url, params) {
    try {
        const response = await fetch(`${url}?${params}`);
    
        if(env != 'prod') console.log("Response status : "+ response.status + ", URL : "+ url)
    
        if(response.status == 200){
            const data = await response.json();
            // if(env != 'prod') console.log(url, JSON.stringify(data);
            return data;
        }
        else if (response.status == 500) {
            let data = {
                Message: 'Response status: '+response.status,
            }
            return data;
        }
        else{
            const data = await response.json();
           errLog("Invalid response from makeRequestWithParams URL: "+ url +", response status: "+response.status+", Response : "+ JSON.stringify(data));
            return data;
        }
    } catch (e) {
        if(env != 'prod') console.log(e);
       errLog("Error occured in makeRequestWithParams : "+ e +", URL:"+ url + ", Response : "+ JSON.stringify(data));
    }
    

}

function getAllTrades(){
    try {
        // loop2
        let body={};
        allMap.forEach((value,key)=>{
            // if(env != 'prod') console.log(value,key);
            if(key){
                // const token = +key;
                let keyArr = key.split('_');
                //const nType = keyArr[0];
                //const token = +keyArr[1];
                let month;
                let expiry;
                let expiryTag;
                let S; // strike
                let type;
                let lotSize;
                let currentExpiry;
                let embedTrade;
                let futMapKey;
                //console.log(stockObj)
                //console.log(stockObj[keyArr[0]+'_'+keyArr[1]])
                const m = stockObj[keyArr[0]+'_'+(+keyArr[1])];
                //console.log(m.nType);
  
                if(isBseEnable == 'true'){
                    if(m.nType == 'BFO'){
                        //type = value[6]?.replace(/(\r\n|\n|\r)/gm, '');
                        if(m.option){ type = m.option} 
                        else{ type = 'XX'}
                        //lotSize = m.lotSize;
                        let mD = new Date(m.expiry);
                        let year = new Date(m.expiry).getFullYear();
                        let monthNormal = mD.getMonth(mD)+1;
                        let month = monthObj[monthNormal];
                        let dd; let mm ;
                        if(mD.getDate() <= 9){ dd = '0'+ mD.getDate() }else{ dd = mD.getDate()}
                        if((mD.getMonth()+1) <= 9){ mm = '0'+ (mD.getMonth()+1)}else{ mm = (mD.getMonth()+1)}
                        expiry = dd + '-' + mm + '-' + mD.getFullYear() + ` ${marketCloseFO}`;
                        if(m.strike!=0){
                            S = (+m.strike);
                        }else{
                            S= 0;
                        }
                        futMapKey = m.name+'_BSEFO'+'_'+month+year;
                        if(futFOExpDictionary.has(futMapKey)) {
                        let savedExpiry = futFOExpDictionary.get(futMapKey);
                        if(savedExpiry == expiry) expiryTag = 'M';
                        else expiryTag = 'W';
                            }
                            else {
                                expiryTag = 'L';
                            }
                        embedTrade = {
                            T: m.nType,
                            ET: +m.token,
                            S,
                            I: type,
                            L: +m.lotSize,
                            E: expiry,
                            TG: expiryTag,
                            //F : value[18]
                        }
                       //if(type=='XX') console.log(embedTrade);
                    }
                    else if(m.nType == 'BSE'){
                        type = m.option //value[6]?.replace(/(\r\n|\n|\r)/gm, '');
                        lotSize = m.lotSize;
                        S = '-';
                        embedTrade = {
                            T: m.nType,
                            ET: +m.token,
                            //S,
                            //I: type,
                            L: +m.lotSize,
                            //E: expiry,
                            //TG: expiryTag,
                            F : m.fname,
                            SRS: m.SRS
                        }
                        if(keyArr[0] < 0){
                            embedTrade = {
                                T: m.nType,
                                ET: +m.token,
                                //S,
                                //I: type,
                                L: +m.lotSize,
                                //E: expiry,
                                //TG: expiryTag,
                                F : m.fname,
                                SRS: m.SRS
                            }
                        }
                        //console.log(embedTrade);
                        //console.log('BSE ' +value[4]);
                    }
                    
                }
                if(m.nType == 'NSE' || m.nType == 'NFO' || m.nType == 'NCD'){
                    lotSize = m.lotSize;
                    type = m.option?.replace(/(\r\n|\n|\r)/gm, '');
                    //if(nType == 'NSE'){
                        embedTrade = {
                            T: m.nType,
                            F: m.fname,
                            ET: +m.token,
                            L: +m.lotSize,
                            SRS: m.SRS
                        }
                       // console.log(embedTrade);
    
                        if( m.strike > 0){
                            S = +m.strike;
                        }
                    //}
                    if(m.nType == 'NCD'){ //NSECD
                        //console.log('NCD ' +value[4]);
                        expiry = getCustomDateforAll(m.expiry).fullDate;
                        month = getCustomDateforAll(m.expiry).month;
                        //console.log(expiry);
                        //console.log(month);
                        //to set weekly and monthly expiry tag
                        let year = new Date(m.expiry).getFullYear();
                        futMapKey = m.name+'_NSECD'+'_'+month+year;
                        if(m.strike > 0){
                            S = m.strike;
                        }
                        if(futCDExpDictionary2.has(futMapKey)) {
                            let savedExpiry = futCDExpDictionary2.get(futMapKey);
                            if(savedExpiry == expiry) expiryTag = 'M';
                            else expiryTag = 'W';
                        }
                        else {
                            expiryTag = 'L';
                        }
                        embedTrade = {
                            T: m.nType,
                            ET: m.token,
                            S,
                            I: m.option,
                            L: +m.lotSize,
                            E: expiry,
                            TG: expiryTag,
                            //F : value[2]
                        }
                        //console.log(embedTrade);
                    }
                    else if(m.nType == 'NFO'){ //NSEFO
                        //console.log('NFO ' +value[4]);
                        expiry = getCustomDateforAll(m.expiry).fullDate;
                        month = getCustomDateforAll(m.expiry).month;
                        //console.log(expiry);
                        //console.log(month);
                        //to set weekly and monthly expiry tag
                        let year = new Date(m.expiry).getFullYear();
                        futMapKey = m.name+'_NSEFO'+'_'+month+year;
                        if(m.strike > 0){
                            S = +m.strike;
                        }
                        if(futFOExpDictionary.has(futMapKey)) {
                            let savedExpiry = futFOExpDictionary.get(futMapKey);
                            if(savedExpiry == expiry) expiryTag = 'M';
                            else expiryTag = 'W';
                        }
                        else {
                            expiryTag = 'L';
                        }
                        embedTrade = {
                            T: m.nType,
                            ET: +m.token,
                            S,
                            I: m.option,
                            L: +m.lotSize,
                            E: expiry,
                            TG: expiryTag,
                            //F : value[2]
                        }
                        //console.log(embedTrade);
                    }
                }
                if(isMcxEnable == 'true'){
                    if(m.nType == 'MCX'){
                        expiry = getCustomDateforAll(m.expiry).fullDate;
                        month = getCustomDateforAll(m.expiry).month;
                        //console.log(expiry);
                        //console.log(month);
                        //to set weekly and monthly expiry tag
                        let year = new Date(m.expiry).getFullYear();
                        futMapKey = m.name+'_MCX_'+month+year;
                        if(m.strike > 0){
                            S = +m.strike;
                        }
                        //console.log(futMCXExpDictionary2);
                        if(futMCXExpDictionary.has(futMapKey)) {
                            //console.log(futFOExpDictionary)
                            let savedExpiry = futMCXExpDictionary.get(futMapKey);
                            //console.log(savedExpiry);
                            //console.log('Saved Expiry: ' ,savedExpiry , 'Current Expiry: ' , expiry );
                            if(savedExpiry == expiry) expiryTag = 'M';
                            else expiryTag = 'W';
                        }
                        else {
                            expiryTag = 'L';
                        }
                        embedTrade = {
                            T: m.nType,
                            ET: +m.token,
                            S,
                            I: m.option,
                            L: +m.lotSize,
                            E: expiry,
                            TG: expiryTag,
                            //F : value[2]
                        }
                        //console.log(embedTrade , m.name);
                    }
                }
                //commented for testing new logic on 21/08/2024
                /*if(nType == 'BFO'){
                    //type = value[6]?.replace(/(\r\n|\n|\r)/gm, '');
                    if(!value[6]){ type = 'XX'} else{ type = value[6]}
                    lotSize = value[9];
                    let m = new Date(value[4]);
                    let year = new Date(value[4]).getFullYear();
                    let monthNormal = m.getMonth(m)+1;
                    let month = monthObj[monthNormal];
                    let dd; let mm ;
                    if(m.getDate() <= 9){ dd = '0'+ m.getDate() }else{ dd = m.getDate()}
                    if((m.getMonth()+1) <= 9){ mm = '0'+ (m.getMonth()+1)}else{ mm = (m.getMonth()+1)}
                    expiry = dd + '-' + mm + '-' + m.getFullYear() + ' 15:30:00';
                    if(value[5]!=0){
                        S = (+value[5]);
                    }
                    futMapKey = value[3]+'_'+month+year;
                    if(futFOExpDictionary.has(futMapKey)) {
                    let savedExpiry = futFOExpDictionary.get(futMapKey);
                    if(savedExpiry == expiry) expiryTag = 'M';
                    else expiryTag = 'W';
                        }
                        else {
                            expiryTag = 'L';
                        }

                    embedTrade = {
                        T: nType,
                        ET: +token,
                        S,
                        I: type,
                        L: +lotSize,
                        E: expiry,
                        TG: expiryTag,
                        //F : value[18]
                    }
                    //console.log(embedTrade);
                    //console.log(dd + '-' + mm + '-' + m.getFullYear() + ' 15:30:00')
                    //console.log('BFO ' + value[4] + '  15:30:00');
                    //expiry = getCustomDateforAll((value[4]+315532800)*1000).fullDate;
                    //month = getCustomDateforAll((value[4]+315532800)*1000).month;

                    //to set weekly and monthly expiry tag
                    //let year = new Date((value[4]+315532800)*1000).getFullYear();
                    //let futMapKey = value[1]+'_'+month+year;
                }
                else if(nType == 'BSE'){
                    type = '-' //value[6]?.replace(/(\r\n|\n|\r)/gm, '');
                    lotSize = value[5];
                    S = '-';
                    embedTrade = {
                        T: nType,
                        ET: +token,
                        //S,
                        //I: type,
                        L: +lotSize,
                        //E: expiry,
                        //TG: expiryTag,
                        F : value[3]
                    }
                    if(value[0] < 0){
                        embedTrade = {
                            T: nType,
                            ET: +token,
                            //S,
                            //I: type,
                            L: +lotSize,
                            //E: expiry,
                            //TG: expiryTag,
                            F : value[2]
                        }
                    }
                    //console.log(embedTrade);
                    //console.log('BSE ' +value[4]);
                }else if(nType == 'NSE' || nType == 'NFO' || nType == 'NCD'){
                    //console.log('NSE ' +value[4]);
                    lotSize = value[7];
                    type = value[14]?.replace(/(\r\n|\n|\r)/gm, '');
                    //if(nType == 'NSE'){
                        embedTrade = {
                            T: nType,
                            F: value[2],
                            ET: +token,
                            L: +value[7],
                        }
                       // console.log(embedTrade);
    
                        if(value[5]!=0){
                            S = +value[5];
                        }

                        expiry = getCustomDateforAll(value[4]).fullDate;
                        month = getCustomDateforAll(value[4]).month;
                        //console.log(expiry);
                        //console.log(month);
                        //to set weekly and monthly expiry tag
                        let year = new Date(value[4]).getFullYear();
                        futMapKey = value[1]+'_'+month+year;
                    //}
                    if(nType == 'NCD'){ //NSECD
                        //console.log('NCD ' +value[4]);
                        if(value[5]!=0){
                            S = +value[5];
                        }
                        if(futCDExpDictionary2.has(futMapKey)) {
                            let savedExpiry = futCDExpDictionary2.get(futMapKey);
                            if(savedExpiry == expiry) expiryTag = 'M';
                            else expiryTag = 'W';
                        }
                        else {
                            expiryTag = 'L';
                        }
                        embedTrade = {
                            T: nType,
                            ET: +token,
                            S,
                            I: type,
                            L: +lotSize,
                            E: expiry,
                            TG: expiryTag,
                            //F : value[2]
                        }
                        //console.log(embedTrade);
                    }
                    else if(nType == 'NFO'){ //NSEFO
                        //console.log('NFO ' +value[4]);
                        if(value[5]!=0){
                            S = +value[5];
                        }
                        if(futFOExpDictionary.has(futMapKey)) {
                            let savedExpiry = futFOExpDictionary.get(futMapKey);
                            if(savedExpiry == expiry) expiryTag = 'M';
                            else expiryTag = 'W';
                        }
                        else {
                            expiryTag = 'L';
                        }
                        embedTrade = {
                            T: nType,
                            ET: +token,
                            S,
                            I: type,
                            L: +lotSize,
                            E: expiry,
                            TG: expiryTag,
                            //F : value[2]
                        }
                        //console.log(embedTrade);
                    }
                }*/
                /*if(nType == 'BSE'){ // !=NSECM
                    console.log(value[5]);
                    expiry = getCustomDateforAll((value[4]+315532800)*1000).fullDate;
                    month = getCustomDateforAll((value[4]+315532800)*1000).month;

                    //to set weekly and monthly expiry tag
                    let year = new Date(value[4]).getFullYear();
                    let futMapKey = value[1]+'_'+month+year;

                    /*if(nType == 'NCD'){ //NSECD
                        if(futCDExpDictionary2.has(futMapKey)) {
                            let savedExpiry = futCDExpDictionary2.get(futMapKey);
                            if(savedExpiry == expiry) expiryTag = 'M';
                            else expiryTag = 'W';
                        }
                        else {
                            expiryTag = 'L';
                        }
                    }
                    else if(nType == 'NFO'){ //NSEFO
                        if(futFOExpDictionary.has(futMapKey)) {
                            let savedExpiry = futFOExpDictionary.get(futMapKey);
                            if(savedExpiry == expiry) expiryTag = 'M';
                            else expiryTag = 'W';
                        }
                        else {
                            expiryTag = 'L';
                        }
                    }
                    
                }*/


                
                /*if(value[5]!=0){
                    S = +value[5];
                }*/
                

                // embedTrade = {
                //     nType,
                //     name: value[1],
                //     fullName: value[2],
                //     token: +token,
                //     option,
                //     strike,
                //     instrumentType: type,
                //     lotSize: +value[7],
                //     month,
                //     expiry,
                //     expiryTag,
                //     exchange,
                //     exchangeToken: +value[13],
                // }

                /*if(nType == 'NSE'){
                    embedTrade = {
                        T: nType,
                        F: value[2],
                        ET: +token,
                        L: +value[7],
                    }
                }
                else{
                    embedTrade = {
                        T: nType,
                        ET: +token,
                        S,
                        I: type,
                        L: +lotSize,
                        E: expiry,
                        TG: expiryTag,
                        F : value[18] || value[3]
                    }
                }*/

                // If position is not an array
                //console.log(body[value[1]]);
                //console.log(embedTrade);
                if(m.nType == 'NSE' || m.nType =='NFO' || m.nType == 'NCD' || m.nType=='BSE'){
                    if (!body[m.name])
                        body[m.name] = [];
                    body[m.name].push(embedTrade);
                }
                if(m.nType == 'MCX'){
                    if (!body[m.name])
                        body[m.name] = [];
                    body[m.name].push(embedTrade);
                }
                if(m.nType =='BFO'){
                    if (!body[m.name])
                        body[m.name] = [];
                    body[m.name].push(embedTrade);
                }

            }
            
        })
        return body;
    } catch (e) {
       errLog("Error occured in getAllTrades : "+ e);
    }
    
}

/**
 * @description  Extracts the date portion from an expiry datetime string (e.g. "dd-mm-yyyy 15:30:00" → "dd-mm-yyyy").
 * @param {string} expiry - A full expiry datetime string with date and time separated by a space.
 * @returns {string} The date-only portion, or '-' if the input is invalid.
 */
function getExpiryDateOnly(expiry) {
  try {
    if (!expiry || typeof expiry !== "string") return "-";
    return expiry.split(" ")[0] || "-";
  } catch (e) {
    errLog("Error occured in getExpiryDateOnly : " + e);
    return "-";
  }
}

/**
 * @description  Transforms the flat allTrades object into a compact nested structure grouped by symbol → exchange → expiry, with a schema descriptor for the frontend to decode.
 * @param {Object} sourceTrades - The flat trades object from getAllTrades(), keyed by symbol name with arrays of trade objects.
 * @returns {Object} A compact payload containing `schema` (decode map) and `data` (nested symbol/exchange/expiry groups with compressed arrays).
 */
function buildcompactAllTradesWithSchema(sourceTrades) {
    const compactPayload = {
        schema: {
            cash: ["ET", "F", "SRS"],
            opt: ["ET", "S"],
            fut: ["ET"],
            meta: ["TG"],
        },
        data: {},
    };

    try {
        if (!sourceTrades || typeof sourceTrades !== 'object') return compactPayload;

        Object.keys(sourceTrades).forEach((symbol) => {
            const trades = sourceTrades[symbol];
            if (!Array.isArray(trades) || trades.length === 0) return;

            const symbolObj = {};

            trades.forEach((trade) => {
                if (!trade || trade.ET === undefined || trade.ET === null || !trade.T) return;

                const exch = trade.T;

                if (exch === 'NSE' || exch === 'BSE') {
                    if (!symbolObj[exch]) symbolObj[exch] = {};
                    if (!symbolObj[exch].cash) symbolObj[exch].cash = [];
                    symbolObj[exch].cash.push([
                      +trade.ET,
                      trade.F || "",
                      trade.SRS || "",
                    ]);
                    return;
                }

                const expiryKey = getExpiryDateOnly(trade.E);

                if (!symbolObj[exch]) symbolObj[exch] = {};
                if (!symbolObj[exch][expiryKey]) {
                    symbolObj[exch][expiryKey] = {
                        meta: [trade.TG || ''],
                    };
                }

                const inst = trade.I || 'XX';
                if (!symbolObj[exch][expiryKey][inst]) symbolObj[exch][expiryKey][inst] = [];

                if (inst === 'XX') {
                    symbolObj[exch][expiryKey][inst].push([+trade.ET]);
                } else {
                    symbolObj[exch][expiryKey][inst].push([
                        +trade.ET,
                        trade.S !== undefined && trade.S !== null && trade.S !== '' ? +trade.S : null,
                    ]);
                }
            });

            if (Object.keys(symbolObj).length > 0) compactPayload.data[symbol] = symbolObj;
        });

        return compactPayload;
    } catch (e) {
        errLog("Error occured in buildcompactAllTradesWithSchema : " + e);
        return compactPayload;
    }
}

/**
 * @description  Extracts only NSE and BSE cash segment entries from the compact trades payload for lightweight symbol search on the frontend.
 * @param {Object} sourceTrades - The compact trades object returned by buildcompactAllTradesWithSchema.
 * @returns {Object} A map of symbol → exchange → cash arrays, excluding FO/CD/MCX and derivatives.
 */
function extractCashEntriesForLiteSearch(sourceTrades) {
    const obj = {};
    try {
        if (!sourceTrades || typeof sourceTrades !== 'object') return obj;
        // Implement logic to build symbol full name map based on sourceTrades but only for NSE and BSE exchanges and CM not for FO, CD, MCX and also not for options and futures. Only for cash segment.
        
        for(const trade in sourceTrades.data) {
            obj[trade] = {};
            const exchanges = Object.keys(sourceTrades.data[trade]); 
            exchanges.forEach(exchange => {
                const exchData = sourceTrades.data[trade][exchange];
                if ((exchange === 'NSE' || exchange === 'BSE') && exchData && exchData.cash) {
                // if ((exchange === 'NSE' || exchange === 'BSE') && sourceTrades.data[trade][exchange].cash) {
                    // obj[trade][exchange] = sourceTrades.data[trade][exchange].cash;
                    obj[trade][exchange] = exchData.cash;
                }
            });
            if (Object.keys(obj[trade]).length === 0) delete obj[trade];
         }
    }
    catch (error) {
         errLog("Error occured in extractCashEntriesForLiteSearch : " + error);
    }
    return obj;
}

function getTrades(positionsFetched) {
    try {
        let body = {};
        let strike;
        positionsFetched.forEach(position => {
            try {
                const positionName = position.Symbol;
            // console.log(positionName);
            const exchange = position.Exchange;
            position.PositionInfo.forEach(trade => {

                // if(env != 'prod') console.log(positionName,trade); //28-9-2022
                const token = trade.InstrumentToken + '';
                // console.log(token);
                const tempRow = stockMap.get(exchange+'_'+token);
                if(!tempRow) return
                // if(env != 'prod') console.log(tempRow)
                let option = '';
                // let type = tempRow[14].replace(/(\r\n|\n|\r)/gm, '');
                let type = trade.ScripType;
                if (type == 'CE') {
                    option = 'CALL';
                } else if (type == 'PE') {
                    option = 'PUT';
                } else if (type == 'XX') {
                    option = 'FUT';
                }

                let multiplier;
                let pnlMultiplier;
                let qty;
                let pnl;
                if(exchange == 'NSECD'){
                    multiplier = +tempRow[70];
                    qty = trade.Direction == 'SELL' ? -Math.abs(trade.Quantity) : Math.abs(trade.Quantity);
                    pnl = ((+trade.PrimaryLTP/100) - trade.Price) * qty;
                    pnl = pnl * multiplier;
                }
                else if(exchange == 'MCX'){
                    const mcxMultipliers = getMCXContractMultipliers(tempRow);
                    multiplier = mcxMultipliers.lotMultiplier;
                    pnlMultiplier = mcxMultipliers.pnlMultiplier;
                    qty = trade.Direction == 'SELL' ? -Math.abs(trade.Quantity) : Math.abs(trade.Quantity);
                    pnl = ((+trade.PrimaryLTP/100) - trade.Price) * qty;
                    if (Number.isFinite(pnlMultiplier)) pnl *= pnlMultiplier;
                }
                else{
                    qty = trade.Direction == 'SELL' ? -Math.abs(trade.Quantity) : Math.abs(trade.Quantity);
                    pnl = ((+trade.PrimaryLTP/100) - trade.Price) * qty;
                }

                // let altToken = 0;
                // if (type != 'XX') altToken = +tempRow[15];

                let altToken = trade.SecondaryToken;

                let embedTrade;
                if (type == 'XX') {
                    embedTrade = {
                        name: positionName,
                        token: +token,
                        option,
                        instrumentType: type,
                        month: getCustomDate(exchange == 'MCX' ? tempRow[54]:tempRow[4]).month,
                        expiry: getCustomDate(exchange == 'MCX' ? tempRow[54]:tempRow[4]).fullDate,
                        qty: qty,
                        avg: trade.Price,
                        direction: trade.Direction,
                        BEP: trade.Price,
                        strikeDifference: position.StrikeDifference,

                        //change from 0
                        // pnl: ((+trade.PrimaryLTP/100) - trade.Price) * qty,
                        pnl: pnl == -0 ? 0 : pnl,
                        ltp: +trade.PrimaryLTP / 100, // updated on 28102022 by Prajakta for incorect initial ltp
                        underlyingLTP: +trade.UnderlyingLTPInRs,
                        ATMIV: +trade.ATMIV,
                        spotLTP : +trade.SpotLTP / 100, // added on 10-02-2022 parth
                        multiplier, // added on 23-02-2023 parth
                        pnlMultiplier,
                        lotSize: exchange == 'MCX' ? +tempRow[20]:+tempRow[9], //added on 11feb 2026 balram
                        isChecked: true, //added isChecked true for default value
                    }
                } else {
                    embedTrade = {
                        name: positionName,
                        token: +token,
                        altToken, 
                        strike: exchange == 'MCX' ? +tempRow[55]:+tempRow[5],
                        option,
                        instrumentType: type,
                        month: getCustomDate(exchange == 'MCX' ? tempRow[54]:tempRow[4]).month,
                        expiry: getCustomDate(exchange == 'MCX' ? tempRow[54]:tempRow[4]).fullDate,
                        IV: 0,
                        qty: qty,
                        avg: trade.Price,
                        direction: trade.Direction,
                        BEP: trade.Price,
                        strikeDifference: position.StrikeDifference,

                        //change from 0
                        // pnl: ((+trade.PrimaryLTP/100) - trade.Price) * qty,
                        pnl: pnl == -0 ? 0 : pnl,
                        ltp: +trade.PrimaryLTP / 100, // updated on 28102022 by Prajakta for incorect initial ltp
                        underlyingLTP: +trade.UnderlyingLTPInRs,
                        ATMIV: +trade.ATMIV,
                        CELTP: type == 'CE' ? +trade.PrimaryLTP / 100 : +trade.SecondaryLTP / 100,
                        PELTP: type == 'PE' ? +trade.PrimaryLTP / 100 : +trade.SecondaryLTP / 100,
                        spotLTP : +trade.SpotLTP / 100, // added on 10-02-2022 parth
                        multiplier, // added on 23-02-2023 parth
                        pnlMultiplier,
                        lotSize: exchange == 'MCX' ? +tempRow[20]:+tempRow[9], //added on 11feb 2026 balram
                        isChecked: true, //added isChecked true for default value
                    }
                }

                // If position is not an array
                if (!body[positionName])
                    body[positionName] = [];
                body[positionName].push(embedTrade);

            });
            } catch (error) {
                errLog("Error occured in getTrades forEACH: "+error);
            }
            
        });

        return body;
    } catch (e) {
        errLog("Error occured in getTrades : "+ e);
    }
    
}

function getInstaTrades(positionsFetched) {
    try {
        let body = {};
        if(!positionsFetched) return body
        positionsFetched.forEach(position => {
            const token =position.Token;
            const exchange = position.Segment;
            let positionName;
            let lotSize;
            let type;
            if(exchange== "NSEFO"){
                exchange ='NFO';
            }else if(exchange== "BSEFO"){
                exchange = 'BFO';
            }else if(exchange== "NSECM"){
                exchange = 'NSE';
            }else if(exchange== "BSECM"){
                exchange = 'BSE';
            }else if(exchange == 'MCX'){
                exchange = 'MCX'
            }

            const tempRow = stockObj(exchange+'_'+token);
            // if(exchange == 'NSEFO' || exchange == 'NSECD' || exchange == 'BSEFO'){
                positionName = tempRow.name;
                lotSize = +tempRow.lotSize;
                type = tempRow.option.replace(/(\r\n|\n|\r)/gm, '');
            // }
            // if(exchange == 'NSECM' || exchange == 'BSECM'){
            //     positionName = tempRow[1];
            //     lotSize = +tempRow[5];
            // }
           
            if(!tempRow) return;
            let option = '';
            if (type == 'CE') {
                option = 'CALL';
            } else if (type == 'PE') {
                option = 'PUT';
            } else if (type == 'XX') {
                option = 'FUT';
            }
            let multiplier;
            // if(exchange == 'NSEFO' || exchange =='BSEFO'){
                multiplier = +tempRow.multiplier;
            // }if(exchange == 'NSECD'){
            //     multiplier = tempRow[70];
            // }
            let qty;
            let pnl;
            let lots=position.Lots
            qty = position.Direction == 'SELL' ? -Math.abs(position.Qty) : Math.abs(position.Qty);
            pnl = 0;
            let embedTrade;
            if (type == 'XX') {
                embedTrade = {
                    name: positionName,
                    token: +token,
                    option,
                    exchange,
                    lots,
                    instrumentType: type,
                    date:getCustomDate(tempRow.expiry).day,
                    month: getCustomDate(tempRow.expiry).month,
                    expiry: getCustomDate(tempRow.expiry).fullDate,
                    lotSize,
                    qty: qty,
                    avg: position.Price,
                    direction: position.Direction,
                    BEP: position.Price,
                    price: position.Price,

                    // strikeDifference: position.StrikeDifference,
                    //change from 0
                    realisedPnl: position.RealisedPnL,
                    ltp: position.Price,
                    underlyingLTP: position.Price,
                    // ATMIV: +trade.ATMIV,
                    // spotLTP : +trade.SpotLTP / 100, // added on 10-02-2022 parth
                    multiplier, // added on 23-02-2023 parth
                    Time: position.Time,
                    tickSize: '0.05' //tempRow[6],
                }
            } else {
                embedTrade = {
                    name: positionName,
                    token: +token,
                    // altToken,
                    strike: +tempRow[5],
                    option,
                    exchange,
                    lots,
                    instrumentType: type,
                    date:getCustomDate(tempRow.expiry).day,
                    month: getCustomDate(tempRow.expiry).month,
                    expiry: getCustomDate(tempRow.expiry).fullDate,
                    IV: 0,
                    qty: qty,
                    avg: position.Price,
                    direction: position.Direction,
                    BEP: position.Price,
                    price: position.Price,

                    // strikeDifference: position.StrikeDifference,
                    //change from 0
                    // pnl: ((+trade.PrimaryLTP/100) - trade.Price) * qty,
                    realisedPnl: position.RealisedPnL,
                    ltp: position.Price, // updated on 28102022 by Prajakta for incorect initial ltp
                    underlyingLTP: position.Price,
                    // ATMIV: +trade.ATMIV,
                    CELTP: position.Price,
                    PELTP: position.Price,
                    // spotLTP : +trade.SpotLTP / 100, // added on 10-02-2022 parth
                    multiplier, // added on 23-02-2023 parth
                    Time: position.Time,
                    tickSize: '0.05', //tempRow[6],
                    lotSize,
                }
            }
            // If position is not an array
            if (!body[positionName])
                body[positionName] = [];
            body[positionName].push(embedTrade);
        });
        return body;
    } catch (e) {
        errLog("Error occured in getInstaTrades stock-controller: "+ e);
    }
}

let OTT;
let device;

let infoLogTimeout;
function infoLog(path, evt, msg){
    try {
        let d = new Date();
        let date = d.getDate();
        let mon = d.getMonth()+1;
        let year = d.getFullYear();
        let logFiledate = `${date}-${mon}-${year}`;
        let logFilename = `${infoLogFolder}LOG_${logFiledate}.txt`;
        if(fs.existsSync(logFilename)){
            fs.appendFile(logFilename, new Date().toLocaleString() + "|" + path.toUpperCase() + "|" + evt + "|" + msg + "\r\n", (err) => {
                if (err) {
                    if (err.code == 'EBUSY') {
                        let pendingPath = path
                        let pendingEvt = evt
                        let pendingMsg = msg
                        clearTimeout(infoLogTimeout);
                        infoLogTimeout = setTimeout(() => infoLog(pendingPath, pendingEvt, pendingMsg), 5000);
                    }
                    else throw err;
                }
            });
        }
        else{
            fs.createWriteStream(logFilename, {
                'flags'   : 'w',
                'encoding': 'utf8',
                'mode'    : '0666',
            });
            fs.appendFile(logFilename, new Date().toLocaleString() + "|" + path.toUpperCase() + "|" + evt + "|" + msg + "\r\n", (err) => {
                if (err) {
                    if (err.code == 'EBUSY') {
                        let pendingPath = path
                        let pendingEvt = evt
                        let pendingMsg = msg
                        clearTimeout(infoLogTimeout);
                        infoLogTimeout = setTimeout(() => infoLog(pendingPath, pendingEvt, pendingMsg), 5000);
                    }
                    else throw err;
                }
            });
        } 
    } catch (error) {
        errLog('Error occured in controller infoLog: '+error);
    }
    
}

let spotTokens = {
    NIFTY: '-999',
    BANKNIFTY: '-888',
    FINNIFTY: '-1111',
    // NIFTYNXT50: '-4420',
    SENSEX: '-2222',
    BANKEX: '-5656',
    FOCIT: '-777'
}

let errLogTimeout;
function errLog(msg){
    let d = new Date();
    let date = d.getDate();
    let mon = d.getMonth()+1;
    let year = d.getFullYear();
    let logFiledate = `${date}-${mon}-${year}`;
    let logFilename = `${errLogFolder}LOG_${logFiledate}.txt`;

    let options = {
        year: 'numeric',
        month: 'numeric',
        day: 'numeric',
        hour: 'numeric',
        minute: 'numeric',
        second: 'numeric',
        fractionalSecondDigits: 3
    }

    if(fs.existsSync(logFilename)){
        fs.appendFile(logFilename, new Date().toLocaleString("en-IN",options) +" : "+ msg + "\r\n", (err) => {
            if (err) {
                if (err.code == 'EBUSY') {
                    let pendingMsg = msg
                    clearTimeout(errLogTimeout);
                    errLogTimeout = setTimeout(() => errLog(pendingMsg), 5000);
                }
                else throw err;
            }
        });
    }
    else{
        fs.createWriteStream(logFilename, {
            'flags'   : 'w',
            'encoding': 'utf8',
            'mode'    : '0666',
        });
        fs.appendFile(logFilename, new Date().toLocaleString("en-IN",options) +" : "+ msg + "\r\n", (err) => {
            if (err) {
                if (err.code == 'EBUSY') {
                    let pendingMsg = msg
                    clearTimeout(errLogTimeout);
                    errLogTimeout = setTimeout(() => errLog(pendingMsg), 5000);
                }
                else throw err;
            }
        });
    }
    
}
if (env == 'dev') {

    const parser = require('@babel/parser');
    const traverse = require('@babel/traverse').default;
    const path = require('path');
    const generate = require("@babel/generator").default;

    // --- Utility to check DOM access ---
    function isDOMAccess(init) {
        if (!init) return false;
        let current = init;
        while (current.type === "CallExpression" || current.type === "MemberExpression") {
            if (current.type === "CallExpression") {
                current = current.callee;
            } else if (current.type === "MemberExpression") {
                current = current.object;
            }
        }
        return current.type === "Identifier" && ["document", "window"].includes(current.name);
    }

    // --- Extract globals and evaluate ---
    function extractGlobalVariables(filePath, moduleName) {
        /*
        this function extracts all the global variables present in specified filepath and skips below variable types
        1. variables without identifier eg symbolName = 'NIFTY' // this wont be tracked as it identifier is missing. i.e, let const or var
        2. DOM elements
        3. functions
        4. variables present in skipGlobals array
        */
        const code = fs.readFileSync(filePath, "utf-8");
        const ast = parser.parse(code, {
            sourceType: "script",
        });

        const globals = [];
        let skipGlobals = [];
        if (moduleName == 'strategybot') {
            skipGlobals = ["ocStockSymbolsObj", "tableDataObj", "payoffChart"]
        }

        traverse(ast, {
            VariableDeclaration(path) {
                if (path.parent.type === "Program" && ["let", "const", "var"].includes(path.node.kind)) {
                    path.node.declarations.forEach((decl) => {
                        if (decl.id.type !== "Identifier") return;
                        const name = decl.id.name;

                        if (skipGlobals.includes(name)) return;

                        const init = decl.init;

                        const isFunction =
                            init &&
                            (init.type === "FunctionExpression" || init.type === "ArrowFunctionExpression");

                        if (!isFunction && !isDOMAccess(init)) {
                            let value = undefined;
                            if (init) {
                                try {
                                    // turn AST node into code
                                    const codeStr = generate(init).code;
                                    // evaluate it safely (only works for code that doesn’t depend on DOM/browser)
                                    value = eval(codeStr);
                                } catch (err) {
                                    // fallback: return code string
                                    value = generate(init).code;
                                }
                            }
                            globals.push(name);
                        }
                    });
                }
            },
        });

        errLog(moduleName+"|DEBUG UTILITY|"+JSON.stringify(globals))

        return globals;
    }
    // const jsPath = path.join(__dirname, "../public/js/index-strategybot.js");
    // extractGlobalVariables(jsPath,"strategybot"); 
}


exports.sessiontimeout = async (req, res) => {
    try {
        let theme = 'light'
        return res.render('error/session-timeout', { 
            status: 401,
            message: 'Session Timeout',
            data: {
                theme
            }
        });
    } catch (error) {
        errLog('Error occured in exports.sessiontimeout: ', error)
    }
}

initHealth(errLog); //here i have passed errLog function in the paramter because if export from here then it will considered as a circular dependency issue. 

/*
// Persist landing counts in health.json by incrementing per request.
function writeUserLandingsToHealthJson(workerName = 'default_worker', landingType = '') {
    try {
        if(env == 'dev') return;
        const healthJsonPath = 'data/health.json';
        let healthData = {};
        const now = new Date();
        let currentMonth = now.getMonth() + 1;
        if (currentMonth < 10) currentMonth = '0' + currentMonth;
        let currentDay = now.getDate();
        if (currentDay < 10) currentDay = '0' + currentDay;
        const currentDate = `${currentDay}-${currentMonth}-${now.getFullYear()}`.toLocaleUpperCase();

        // Read existing health.json if it exists
        if (fs.existsSync(healthJsonPath)) {
            const fileContent = fs.readFileSync(healthJsonPath, 'utf8');
            try {
                healthData = JSON.parse(fileContent);
            } catch (parseError) {
                healthData = {};
            }
        }

        // Reset all entries when date changes.
        if (healthData.date !== currentDate) {
            healthData.date = currentDate;
            healthData.userLandings = {};
            healthData.apiErrors = {};
        }

        // Initialize userLandings object if it doesn't exist
        if (!healthData.userLandings) {
            healthData.userLandings = {};
        }

        // Initialize worker entry if it doesn't exist
        if (!healthData.userLandings[workerName]) {
            healthData.userLandings[workerName] = {
                PAYOFF: 0,
                PRICEALERT: 0,
                INSTATRADE: 0,
                STRATEGY: 0,
                lastUpdated: new Date().toISOString(),
            };
        }

        // Increment only the requested landing type.
        if (healthData.userLandings[workerName].hasOwnProperty(landingType)) {
            healthData.userLandings[workerName][landingType] += 1;
        }

        healthData.userLandings[workerName].lastUpdated = new Date().toISOString();

        // Write to health.json
        fs.writeFileSync(healthJsonPath, JSON.stringify(healthData, null, 4), 'utf8');
        
    } catch (error) {
        errLog('Error occurred in writeUserLandingsToHealthJson: ' + error);
    }
}
*/

function getApiErrorsTemplate() {
    const template = {};

    Object.keys(ApiErrors || {}).forEach((apiPath) => {
        template[apiPath] = {};
        Object.keys(ApiErrors[apiPath] || {}).forEach((statusKey) => {
            template[apiPath][statusKey] = 0;
        });
    });

    return template;
}

/*
function writeApiErrorsToHealthJson(workerName = 'default_worker', apiPath = '', statusKey = '') {
    try {
        if(env == 'dev') return;
        const healthJsonPath = 'data/health.json';
        let healthData = {};
        const now = new Date();
        let currentMonth = now.getMonth() + 1;
        if (currentMonth < 10) currentMonth = '0' + currentMonth;
        let currentDay = now.getDate();
        if (currentDay < 10) currentDay = '0' + currentDay;
        const currentDate = `${currentDay}-${currentMonth}-${now.getFullYear()}`.toLocaleUpperCase();

        // Read existing health.json if it exists
        if (fs.existsSync(healthJsonPath)) {
            const fileContent = fs.readFileSync(healthJsonPath, 'utf8');
            try {
                healthData = JSON.parse(fileContent);
            } catch (parseError) {
                healthData = {};
            }
        }

        // Reset all entries when date changes.
        if (healthData.date !== currentDate) {
            healthData.date = currentDate;
            healthData.userLandings = {};
            healthData.apiErrors = {};
        }

        // Initialize apiErrors object if it doesn't exist
        if (!healthData.apiErrors) {
            healthData.apiErrors = {};
        }

        // Initialize worker entry if it doesn't exist
        if (!healthData.apiErrors[workerName]) {
            healthData.apiErrors[workerName] = {
                ...getApiErrorsTemplate(),
                lastUpdated: new Date().toISOString(),
            };
        }

        // Initialize apiPath entry if it doesn't exist
        if (!healthData.apiErrors[workerName][apiPath]) {
            healthData.apiErrors[workerName][apiPath] = {};
        }

        // Initialize statusKey entry if it doesn't exist
        if (!Object.prototype.hasOwnProperty.call(healthData.apiErrors[workerName][apiPath], statusKey)) {
            healthData.apiErrors[workerName][apiPath][statusKey] = 0;
        }

        // Increment the error count for the specific apiPath and statusKey
        healthData.apiErrors[workerName][apiPath][statusKey] += 1;
        healthData.apiErrors[workerName].lastUpdated = new Date().toISOString();

        // Write to health.json
        fs.writeFileSync(healthJsonPath, JSON.stringify(healthData, null, 4), 'utf8');
    } catch (error) {
        errLog('Error occurred in writeApiErrorsToHealthJson: ' + error);
    }
}
*/

function incrementApiErrors(apiPath = '', statusKey = '') {
    try {
        if (!ApiErrors[apiPath]) {
            ApiErrors[apiPath] = {};
        }
        if (!Object.prototype.hasOwnProperty.call(ApiErrors[apiPath], statusKey)) {
            ApiErrors[apiPath][statusKey] = 0;
        }

        ApiErrors[apiPath][statusKey] += 1;
        writeApiErrorsToHealthJson(getWorkerName(), apiPath, statusKey);
    } catch (error) {
        errLog('Error occurred in incrementApiErrors: ' + error);
    }
}

function getWorkerName() {
    try {
        if (process.env.WORKER_NAME) {
            return process.env.WORKER_NAME;
        }
        if (process.env.NODE_APP_INSTANCE !== undefined) {
            return `worker_${process.env.NODE_APP_INSTANCE}`;
        }
        if (process.env.pm_id !== undefined) {
            return `worker_${process.env.pm_id}`;
        }
        return `worker_${process.pid}`;
    } catch (error) {
        errLog('Error occurred in getWorkerName: ' + error);
        return 'default_worker';
    }
}

/*
function readUserLandingsFromHealthJson() {
    try {
        const healthJsonPath = 'data/health.json';
        if (!fs.existsSync(healthJsonPath)) return {};

        const fileContent = fs.readFileSync(healthJsonPath, 'utf8');
        if (!fileContent?.trim()) return {};

        const healthData = JSON.parse(fileContent);
        return healthData?.userLandings || {};
    } catch (error) {
        errLog('Error occurred in readUserLandingsFromHealthJson: ' + error);
        return {};
    }
}

function readApiErrorsFromHealthJson() {
    try {
        const healthJsonPath = 'data/health.json';
        if (!fs.existsSync(healthJsonPath)) return {};

        const fileContent = fs.readFileSync(healthJsonPath, 'utf8');
        if (!fileContent?.trim()) return {};

        const healthData = JSON.parse(fileContent);
        return healthData?.apiErrors || {};
    } catch (error) {
        errLog('Error occurred in readApiErrorsFromHealthJson: ' + error);
        return {};
    }
}
*/

function getUserlandingSummary(userLandings = {}) {
    try {
        const summary = {
            PAYOFF: 0,
            PRICEALERT: 0,
            INSTATRADE: 0,
            STRATEGY: 0,
            lastUpdated: null,
        };

        // Aggregate counts and find the most recent lastUpdated timestamp
        Object.values(userLandings).forEach((workerEntry) => {
            if (!workerEntry || typeof workerEntry !== 'object') return;

            // Aggregate counts for each landing type
            summary.PAYOFF += Number(workerEntry.PAYOFF) || 0;
            summary.PRICEALERT += Number(workerEntry.PRICEALERT) || 0;
            summary.INSTATRADE += Number(workerEntry.INSTATRADE) || 0;
            summary.STRATEGY += Number(workerEntry.STRATEGY) || 0;

            // Update the most recent lastUpdated timestamp
            if (workerEntry.lastUpdated) {
                if (!summary.lastUpdated || new Date(workerEntry.lastUpdated) > new Date(summary.lastUpdated)) {
                    summary.lastUpdated = workerEntry.lastUpdated;
                }
            }
        });

        return summary;
    } catch (error) {
        errLog('Error occurred in getUserlandingSummary: ' + error);
        return {
            PAYOFF: 0,
            PRICEALERT: 0,
            INSTATRADE: 0,
            STRATEGY: 0,
            lastUpdated: null,
        };
    }
}

function getApiErrorsSummary(apiErrorsByWorker = {}) {
    try {
        const summary = getApiErrorsTemplate();

        // Aggregate counts across all workers for each API path and status key
        Object.values(apiErrorsByWorker).forEach((workerEntry) => {
            if (!workerEntry || typeof workerEntry !== 'object') return;

            
            Object.keys(workerEntry).forEach((apiPath) => {
                if (apiPath === 'lastUpdated') return;
                const statusCounts = workerEntry[apiPath];
                if (!statusCounts || typeof statusCounts !== 'object') return;

                if (!summary[apiPath]) {
                    summary[apiPath] = {};
                }

                // Aggregate counts for each status key
                Object.keys(statusCounts).forEach((statusKey) => {
                    if (!Object.prototype.hasOwnProperty.call(summary[apiPath], statusKey)) {
                        summary[apiPath][statusKey] = 0;
                    }
                    summary[apiPath][statusKey] += Number(statusCounts[statusKey]) || 0;
                });
            });
        });

        return summary;
    } catch (error) {
        errLog('Error occurred in getApiErrorsSummary: ' + error);
        return getApiErrorsTemplate();
    }
}

exports.health = async (req, res) => {
    try {
        /*
        const userLandingsFromFile = readUserLandingsFromHealthJson();
        const userLandingsSummary = getUserlandingSummary(userLandingsFromFile);
        const apiErrorsFromFile = readApiErrorsFromHealthJson();
        const apiErrorsSummary = getApiErrorsSummary(apiErrorsFromFile);
        */
        const healthData = readHealthData();
        const userLandingsSummary = getUserlandingSummary(healthData.userLandings);
        const apiErrorsSummary = getApiErrorsSummary(healthData.apiErrors);
        
        res.end(JSON.stringify({
            FileReadDetails,
            UserLandings: userLandingsSummary,
            ApiErrors: apiErrorsSummary,
            ConfigDetails,
            ServerInitializeTime,
        }, null, 5));
    } catch (error) {
        errLog('Error occured in exports.health: ', error)
        
    }
}


exports.home = async (req, res) => {
    let path = 'payoff';
    // const start = Date.now();

    // if(env != 'prod') console.log('req: ',req, 'res: ', res);
    // let logreq = JSON.stringify(req);
    // let logres = JSON.stringify(res);
    // if(env != 'prod') console.log(logreq);

    // errLog("Requested URL: "+ stringify(req) + ",\nResponse : "+ stringify(res));
    let view = "";
    let theme= "";

    try {
        writeUserLandingsToHealthJson(getWorkerName(), 'PAYOFF');

        let cookieIndex;
        req.rawHeaders.forEach((value,index)=>{
            if(value.toLowerCase()=='cookie') cookieIndex = index;
        })
        let cookies;
        if(cookieIndex!=-1){
            cookies=req.rawHeaders[cookieIndex+1]
        }
    
        if (cookies) {
            if (env == 'dev') console.log(`Cookies received: ${cookies}`)
            const cookiesArr = cookies.split('; ').forEach(cookie => {
                const cookieArr = cookie.split("=")
                const key = cookieArr[0];
                const value = cookieArr[1];
                
                res.setHeader("set-cookie",[`${key}=${value};${cookieSecurity}`])
            })
        }
        // deleting following cookies
        res.clearCookie('authToken',{path: '/'})
        res.clearCookie('authToken',{path: '/alert'})
        res.clearCookie('OneTouchBaseURL_ALERT',{path: '/'})
        res.clearCookie('OneTouchBaseURL_ALERT',{path: '/alert'})
        res.clearCookie('authToken',{path: '/insta'})
        res.clearCookie('OneTouchBaseURL_INSTA',{path: '/'})
        res.clearCookie('OneTouchBaseURL_INSTA',{path: '/insta'})
        res.clearCookie('authToken',{path: '/strategybot'})
        res.clearCookie('OneTouchBaseURL_BOT',{path: '/'})
        res.clearCookie('OneTouchBaseURL_BOT',{path: '/strategybot'})

        let query = getQueryWithCookieFallback(req, res);
        let queryArr = Object.keys(query)
        let requiredArr = ['OTT','Flag','rh','Theme','Mode'];
        OTT = query?.OTT;
        errLog('OTT request received: '+OTT);
        let flag = query?.Flag;
        theme = query?.Theme;
        theme = theme?.toLowerCase();
        let rh = query?.rh;
        //changed mode condition 4-1-2023 parth
        let mode = query?.Mode || ''; 
        mode = mode?.toLowerCase();

        device = mode == 'web' ? mode.toUpperCase() : 'MOBILE';

        view = query?.View;
        view = view?.toLowerCase() === "chart" ? "payoff-chart" : "";
        
        let regex = /[^a-zA-Z0-9@_-]/g;

        let queryErrFlag = false;
        Object.keys(req.query).forEach(key => {
            if(!requiredArr.includes(key) && !queryErrFlag) queryErrFlag = true;
            else queryErrFlag = false;
        });
        
        if (!OTT || !flag || !theme || !rh) {
            let errmsg = "Payoff Request: "+ req.originalUrl +', '+ OTT +': one or more url values are missing.';
            // if(env != 'prod') console.log(errmsg);
            errLog(errmsg);
            if(mode=='web')
            return res.render('error/session-timeout-web', { 
                status: 401,
                message: 'Session Timeout',
                data: {
                    theme
                }
            });
            else
            return res.render('error/session-timeout', { 
                status: 401,
                message: 'Session Timeout',
                data: {
                    theme
                }
            });
        }

        if (
            OTT.match(regex) ||
            flag.match(regex) ||
            theme.match(regex) ||
            rh.match(regex) ||
            mode.match(regex)
        ) {
            let errmsg = "Payoff Request: "+ req.originalUrl +', '+ OTT +'one or more invalid values in the url.';
            // if(env != 'prod') console.log(errmsg);
            errLog(errmsg);
            if(mode=='web')
            return res.render('error/session-timeout-web', { 
                status: 401,
                message: 'Session Timeout',
                data: {
                    theme
                } 
            });
            else
            return res.render('error/session-timeout', { 
                status: 401,
                message: 'Session Timeout',
                data: {
                    theme
                } 
            });
        }

        if(rh.toLowerCase() != 'n'){
            if(mode=='web')
                return res.render('error/invalid-rh-page-web', { 
                    status: 404,
                    message: 'Discontinuing Analyzer feature in KST', 
                    data: {
                        theme,
                        path,
                    } 
                });
                else
                return res.render('error/invalid-rh-page', { 
                    status: 404,
                    message: 'Discontinuing Analyzer feature in KST', 
                    data: {
                        theme,
                        path,
                    } 
                });
        }

        // const socketAPI = process.env.API_SOCKET;
        const validationAPI = process.env.API_VALIDATION;
        const fetchPositionsAPI = process.env.API_FETCH;

        

        let token = '';
        let socketAPI;

        // Validate User
        // let startTimer = Date.now();
        let validationRes;
        let oneTouchBaseURL;

        // to handle validate response delay
        let timeout = 10000;
        const timeoutPromise = new Promise((_, reject)=>{
            setTimeout(() => {
                reject(new Error('Request time out'));
            }, timeout);
        })
        const fetchPromise = fetch(validationAPI, {
            method: 'GET',
            headers: {
                'Content-Type': 'application/json', 
                'Access-Control-Allow-Origin': '*',
                'Authorization-Token': OTT, 
                'rh': rh, 
                'Device': device,
                'Platform': 'PAYOFF'
            }
        })
        Promise.race([fetchPromise, timeoutPromise])
            .then(async (response) => {
                validationRes = await response.json();
                validateSuccess();
            })
            .catch((error)=>{
                errLog('Error occured in validate api: '+error+', OTT: '+OTT);
                if(mode=='web')
                return res.render('error/session-timeout-web', { 
                    status: 401,
                    data: {
                        theme
                    } 
                });
                else
                return res.render('error/session-timeout', { 
                    status: 401,
                    data: {
                        theme
                    } 
                }); 
            });

        // let validationRes = await makeRequest(validationAPI, { 'Authorization-Token': OTT, 'rh': rh, 'Device': device });
        
        // let endTimer = Date.now();
        // let validationResTime = (endTimer - startTimer)/1000+'s';
        // if(env != 'prod') console.log(`[TIMER ${getLogTime()}] Validation API Response time: ${validationResTime}`) 
        // if(env != 'prod') console.log(validationRes)
        
        let validateSuccess = async () => {
        try {
        // if(env != 'prod') console.log(validationRes);
        if (validationRes.ResponseStatus === 0) {
            errLog(`[USER_AUTH] ${OTT}:${validationRes.Message}`);
            token = validationRes.Token;
            socketAPI = validationRes.WebSocketURL; //26-9-2022
            // socketAPI = 'ws://216.73.19.45:11000';
             //socketAPI='wss://nstream.kotaksecurities.com/'  // for testing purpose
            oneTouchBaseURL = validationRes.OneTouchBaseURL;
        } else {
            let errmsg = `Payoff Request: ${req.originalUrl}, [USER_AUTH] OTT-${OTT} rh-${rh}: validationAPI: ${validationAPI}, ${validationRes.Message}`;
            // if(env != 'prod') console.log(errmsg);
            errLog(errmsg);

            if(mode=='web')
            return res.render('error/session-timeout-web', { 
                status: 401,
                message: validationRes.Message, 
                data: {
                    theme
                } 
            });
            else
            return res.render('error/session-timeout', { 
                status: 401,
                message: validationRes.Message, 
                data: {
                    theme
                } 
            });
        }

        let ucc = OTT;

        // Get Positions
        let position
        let positionToken;
        let tokensCM = [];
        let tokensFO = [];
        // let tokensBSE = [];
        let tokensCD = [];
        let tokensMCX = [];
        let tokensBSEFO = [];
        let tokensBSECM = [];
        let positionsFetched = [];

        // startTimer = Date.now();

        positionsFetched = await makeRequest(fetchPositionsAPI , {
            'Authorization-Token': token,
            'Flag': flag,
            'Device': device,
        });
        // infoLog('FETCH_POSITIONS',`${ucc}|${device}`, `Positions fetched: ${JSON.stringify(positionsFetched)}`);
            // positionsFetched =
            //     [
            //         {
            //             "Exchange": "NSEFO",
            //             "Symbol": "BANKNIFTY",
            //             "SpotToken": -888,
            //             "StrikeDifference": 100,
            //             "TimeAdded": "2026-05-06T07:37:55.0628771+05:30",
            //             "PositionInfo": [
            //                 {
            //                     "InstrumentToken": 67263,
            //                     "ScripType": "CE",
            //                     "Quantity": 30,
            //                     "Direction": "SELL",
            //                     "Price": 27.35,
            //                     "RealisedPnL": 707,
            //                     "Expiry": "2026-06-30 15:30:00",
            //                     "SecondaryToken": 67264,
            //                     "PrimaryLTP": "2735",
            //                     "PrimaryIV": 21.31,
            //                     "SecondaryLTP": "1068935",
            //                     "SecondaryIV": 21.31,
            //                     "UnderlyingLTPInRs": 55005,
            //                     "ATMIV": 18.72,
            //                     "SpotLTP": "5454705",
            //                     "SpotPercentChange": "0"
            //                 }
            //             ]
            //         }
            //     ]
        // endTimer = Date.now();
        // if(env != 'prod') console.log(`[TIMER ${getLogTime()}] Fetch API Response time: ${(endTimer - startTimer)/1000}s`) 

        //if(env != 'prod') console.log(!positionsFetched.length, env)

        if (!positionsFetched.length) {
            if(mode=='web')
            return res.render('error/no-positions-web', { 
                status: 404,
                message: 'Positions not found', 
                data: {
                    theme,
                    path,
                } 
            });
            else
            return res.render('error/no-positions', { 
                status: 404,
                message: 'Positions not found', 
                data: {
                    theme,
                    path,
                } 
            });
        }

        // Get cash tokens
        const positionTokens = {};
        // errLog('payoffInterval Positions fetched: '+JSON.stringify(positionsFetched));
        positionsFetched.forEach(position => {
            positionTokens[position.Symbol] = {
                token: +position.SpotToken
            }

            exchange = position.Exchange;
            if(exchange == 'NSECD'){
                tokensCD.push(+position.SpotToken);    
            }
            else if(exchange == 'MCX'){
                tokensMCX.push(+position.SpotToken);
            }
            else if(exchange == 'NSEFO'){
                tokensCM.push(+position.SpotToken);
            }
            else if(exchange == 'BSEFO'){
                 tokensBSECM.push(+position.SpotToken);
            }
        });

        // NIFTY, BANKNIFTY or Alphabetical order
        const positionsArray = Object.keys(positionTokens);
        if (positionsArray.indexOf('NIFTY') >= 0) {
            positionToken = positionTokens['NIFTY'].token;
            position = 'NIFTY';
        } else if (positionsArray.indexOf('BANKNIFTY') >=0 ) {
            positionToken = positionTokens['BANKNIFTY'].token;
            position = 'BANKNIFTY';
        } else if (positionsArray.indexOf('FINNIFTY') >=0 ) {
            positionToken = positionTokens['FINNIFTY'].token;
            position = 'FINNIFTY';
        } else {
            positionsArray.sort();
            positionToken = positionTokens[positionsArray[0]].token;
            position = positionsArray[0];
        }
        positionsFetched.forEach(pos => {
            if(pos.Symbol == position){
                exchange = pos.Exchange;
            }
        });

        positionsFetched.forEach(pos => {
            if(pos.Symbol == position){
                exchange = pos.Exchange;
            }
        });

        // Get trades
        let trades = {}
        trades = getTrades(positionsFetched);

        // setCacheRequest();

        // Add tokens and altTokens to tokensFO, tokensCD, tokensMCX, tokensCM
        if(exchange=='NSEFO')
        trades[position].forEach(obj => {
            obj.token ? tokensFO.push(obj.token) : '';
            obj.altToken ? tokensFO.push(obj.altToken) : '';
        });
        else if(exchange=='NSECD')
        trades[position].forEach(obj => {
            obj.token ? tokensCD.push(obj.token) : '';
            obj.altToken ? tokensCD.push(obj.altToken) : '';
        });
        else if(exchange=='MCX')
        trades[position].forEach(obj => {
            obj.token ? tokensMCX.push(obj.token) : '';
            obj.altToken ? tokensMCX.push(obj.altToken) : '';
        });
        else if(exchange=='NSECM')
        trades[position].forEach(obj => {
            obj.token ? tokensCM.push(obj.token) : '';
            obj.altToken ? tokensCM.push(obj.altToken) : '';
        });
        else if(exchange=='BSECM')
            trades[position].forEach(obj => {
                obj.token ? tokensBSECM.push(obj.token) : '';
                obj.altToken ? tokensBSECM.push(obj.altToken) : '';
        });
        else if(exchange=='BSEFO')
            trades[position].forEach(obj => {
                obj.token ? tokensBSEFO.push(obj.token) : '';
                obj.altToken ? tokensBSEFO.push(obj.altToken) : '';
            });
        
        

        // const end = Date.now();
        // if(env != 'prod') console.log(`[ROOT_ROUTE ${getLogTime()}] Route time: ${(end - start)/1000}s`) 

        // csrf token generation
        // if (req.session.csrf === undefined) {
        //     req.session.csrf = randomBytes(100).toString('base64');
        // }
        // if(env != 'prod') console.log(req.session);

        const payoffPriceAPI = oneTouchBaseURL + process.env.API_PAYOFF_PRICE;
        const payoffTimeAPI = oneTouchBaseURL + process.env.API_PAYOFF_TIME;
        const payoffIVAPI = oneTouchBaseURL + process.env.API_PAYOFF_IV;
        const marginCalAPI = oneTouchBaseURL + process.env.API_MARGIN_CAL;
        const chartGetSpecificAPI = oneTouchBaseURL + process.env.API_CHART_GETSPECIFIC;
        const chartGetIntradayAPI = oneTouchBaseURL + process.env.API_CHART_GETINTRADAY;
        const chartOIAPI = oneTouchBaseURL + process.env.API_CHART_OI;

        res.render('index', { 
            status: 200,
            message: 'Success',
            initialParams: {
                cacheVersion,
                view,
                theme,
                mode,
                device,
                path,
                CDN: process.env.CDN,
                env,
                queryCookieEnabled,
                cache:{
                    exchange,
                }
            },
            data: encryptPayload({
            // data: {
                // credentials: { 
                //     OTT, 
                //     flag,
                //     token
                // }, 
                api: {
                    socketAPI, 
                    validationAPI, 
                    fetchPositionsAPI, 
                    payoffPriceAPI, 
                    payoffTimeAPI, 
                    payoffIVAPI,
                    marginCalAPI,
                    errLogFolder,
                    marketStartFO,
                    marketCloseFO,
                    chartGetSpecificAPI,
                    chartGetIntradayAPI,
                    chartOIAPI
                },
                cache: {
                    position,
                    exchange,
                    positionToken,
                    tokensCM,
                    tokensFO,
                    tokensBSEFO,
                    tokensCD,
                    tokensBSECM,
                    tokensMCX,
                    positionsFetched,
                    trades,
                    positionTokens,
                    cacheVersion,
                    ucc,
                    isWeekendOff,
                    disabledWeekendDays
                },
                view,
                theme,
                mode,
                device,
                path,
                env,
                CDN: process.env.CDN,
            // },
            }),
            // shifted credentials from data to prevent render inside inspect element 7/12/2022 parth
            credentials: encryptPayload({
            // credentials: { 
                OTT, 
                flag,
                token,
                rh
            // },
             }),
            encryptionKey: process.env.ENCRYPTION_SECRET_KEY,
        });
        errLog('OTT page loaded: '+OTT);
        } catch (error) {
            errLog('Error occured in payoff validateSuccess: '+error);
        }
        }

       // if(env != 'prod') console.log(cacheRequest.list_AccountIDs[0].list_Underlyings[0].list_Positions)
        //Margin Calculate
        // const marginCalres = await fetch(marginCalAPI, {
        //     method: 'POST',
        //     headers: {'Authorization-Token': OTT,},
        //     body: [
        //         {
        //         "Exchange": "NSE",
        //         "IntrumentToken": 12312,
        //         "Quantity": -5000		//Pass negative in case of Sell Position
        //         },
        //         {
        //         "Exchange": "NSE",
        //         "IntrumentToken": 12334,
        //         "Quantity": 5000		//Pass positive in case of Buy Position
        //         }
        //     ]
                
        // });
        // marginCalres = await marginCalres.json();
        // if(env != 'prod') console.log(marginCalres)
        

    } catch (err) {
        // if(env != 'prod') console.log(`[Exception : ${getLogTime()}] ${err.message}`);
        // return res.render('index', { 
        //     status: 500,
        //     message: 'Something went wrong',
        //     data: {
        //         theme
        //     } 
        // });
        
        // errLog("Exception : "+ err.toString());

        let errmsg = `Payoff Request: ${req.originalUrl} [SERVER_CRASH] ${err.message}`;
        // if(env != 'prod') console.log(errmsg);
        errLog(errmsg);
        try {
            if(mode=='web')
            return res.render('error/session-timeout-web', { 
                status: 401,
                message: '',
                data: {
                    theme
                } 
            });
            else
            return res.render('error/session-timeout', { 
                status: 401,
                message: '',
                data: {
                    theme
                } 
            });
        } catch (error) {
            errLog(error.message);
        }
       
    }
}

exports.alertHome = async (req, res) => {
    let path = 'alert';
    // const start = Date.now();

    // if(env != 'prod') console.log('req: ',req, 'res: ', res);
    // let logreq = JSON.stringify(req);
    // let logres = JSON.stringify(res);
    // if(env != 'prod') console.log(logreq);

    //errLog("Requested URL: "+ stringify(req) + ",\nResponse : "+ stringify(res));

    let theme= "";

    try {
        writeUserLandingsToHealthJson(getWorkerName(), 'PRICEALERT');
        let token = '';
        let oneTouchBaseURL;
        let cookieIndex;

        req.rawHeaders.forEach((value,index)=>{
            if(value.toLowerCase()=='cookie') cookieIndex = index;
        })
        let cookies;
        if(cookieIndex!=-1){
            cookies=req.rawHeaders[cookieIndex+1]
        }
    
        if (cookies) {
            if (env == 'dev') console.log(`Cookies received: ${cookies}`)
            const cookiesArr = cookies.split('; ').forEach(cookie => {
                const cookieArr = cookie.split("=")
                const key = cookieArr[0];
                const value = cookieArr[1];

                if(key == 'authToken') token = value
                else if(key == 'OneTouchBaseURL_ALERT') oneTouchBaseURL = decodeURIComponent(value)
                
                res.setHeader("set-cookie",[`${key}=${value};${cookieSecurity}`])
            })
        }
        // deleting following cookies
        res.clearCookie('authToken',{path: '/'})
        res.clearCookie('authToken',{path: '/alert'})
        res.clearCookie('OneTouchBaseURL_ALERT',{path: '/'})
        res.clearCookie('OneTouchBaseURL_ALERT',{path: '/alert'})

        let query = getQueryWithCookieFallback(req, res);
        let queryArr = Object.keys(query)
        let requiredArr = ['SLT','Theme','Mode','Flag','rh','Excg','Token'];
        let SLT = query?.SLT;
        errLog('Alert SLT request received: '+SLT);
        theme = query?.Theme;
        theme = theme?.toLowerCase();
        //changed mode condition 4-1-2023 parth
        let mode = query?.Mode; 
        mode = mode?.toLowerCase();

        device = mode == 'web' ? mode.toUpperCase() : 'MOBILE';
        
        let regex = /[^a-zA-Z0-9@%-& _-]/g;

        let queryErrFlag = false;
        Object.keys(req.query).forEach(key => {
            if(!requiredArr.includes(key) && !queryErrFlag) queryErrFlag = true;
        });

        if(!queryErrFlag) {
            queryArr.forEach(key => {
                if((key == 'rh' && query.rh?.match(regex)) || (key == 'Flag' && query.Flag?.match(regex)) || (key == 'Excg' && query.Excg?.match(regex)) || (key == 'Token' && query.Token?.match(regex))) queryErrFlag = true;
            });
        }

        if (!SLT || !theme || queryErrFlag) {
            let errmsg = "Alert Request: "+ req.originalUrl +', '+SLT +': one or more url values are missing.';
            // if(env != 'prod') console.log(errmsg);
           errLog(errmsg);
            if(mode=='web')
            return res.render('error/session-timeout-web', { 
                status: 401,
                message: 'Session Timeout',
                data: {
                    theme
                }
            });
            else
            return res.render('error/session-timeout', { 
                status: 401,
                message: 'Session Timeout',
                data: {
                    theme
                }
            });
        }

        if (
            SLT.match(regex) ||
            theme.match(regex) ||
            mode.match(regex)
        ) {
            let errmsg = "Alert Request: "+ req.originalUrl +', '+SLT +'one or more invalid values in the url.';
            // if(env != 'prod') console.log(errmsg);
           errLog(errmsg);
            if(mode=='web')
            return res.render('error/session-timeout-web', { 
                status: 401,
                message: 'Session Timeout',
                data: {
                    theme
                } 
            });
            else
            return res.render('error/session-timeout', { 
                status: 401,
                message: 'Session Timeout',
                data: {
                    theme
                } 
            });
        }

        // const socketAPI = process.env.API_SOCKET;
        const validationAPI = process.env.API_VALIDATION;
        const validationJWTAPI = process.env.API_VALIDATION_JWT;

        let DeviceIP = req.headers['x-rdwr-ip'];
        if(!DeviceIP){
            DeviceIP = req.headers['x-forwarded-for']?.split(',')[0];
        }

        //market hours
        const bodStartTime=process.env.BOD_START_TIME;
        const bodTime=process.env.BOD_TIME;

        let socketAPI;

        // Validate User
        // let startTimer = Date.now();
        let validationRes;

        // to handle validate response delay
        let timeout = 10000;
        const timeoutPromise = new Promise((_, reject)=>{
            setTimeout(() => {
                reject(new Error('Request time out'));
            }, timeout);
        })
        const fetchPromise = fetch(validationAPI, {
            method: 'GET',
            headers: {
                'Content-Type': 'application/json', 
                'Access-Control-Allow-Origin': '*',
                'Authorization-Token': SLT,
                'IsSession': true,
                'Device': device,
                DeviceIP,
                'Platform': 'ALERT'
            }
        })
        Promise.race([fetchPromise, timeoutPromise])
            .then(async (response) => {
                validationRes = await response.json();
                validateSuccess();
                //#region commented jwt api calling as of now 03-06-2025 [parth]
                // if (validationRes.ResponseStatus == 0) validateSuccess();
                // else{
                //     // to handle validate jwt response delay
                //     let timeout = 10000;
                //     const timeoutPromise = new Promise((_, reject)=>{
                //         setTimeout(() => {
                //             reject(new Error('Request time out'));
                //         }, timeout);
                //     })
                //     const fetchPromise = fetch(validationJWTAPI, {
                //         method: 'GET',
                //         headers: {
                //             'Content-Type': 'application/json', 
                //             'Access-Control-Allow-Origin': '*',
                //             'Authorization-Token': token,
                //             'BaseUrl': oneTouchBaseURL,
                //         }
                //     })
                //     Promise.race([fetchPromise, timeoutPromise])
                //         .then(async (response) => {
                //             validationRes = await response.json();
                //             validateSuccess('validationJWT');
                //         })
                //         .catch((error)=>{
                //             errLog('Error occured in validate jwt api: '+error+', token: '+token);
                //             if(mode=='web')
                //             return res.render('error/session-timeout-web', { 
                //                 status: 401,
                //                 data: {
                //                     theme
                //                 } 
                //             });
                //             else
                //             return res.render('error/session-timeout', { 
                //                 status: 401,
                //                 data: {
                //                     theme
                //                 } 
                //             }); 
                //         });
                // }
                //#endregion
            })
            .catch((error)=>{
                errLog('Error occured in validate api: '+error+', SLT: '+SLT);
                if(mode=='web')
                return res.render('error/session-timeout-web', { 
                    status: 401,
                    data: {
                        theme
                    } 
                });
                else
                return res.render('error/session-timeout', { 
                    status: 401,
                    data: {
                        theme
                    } 
                }); 
            });
        // let validationRes = await makeRequest(validationAPI, { 'Authorization-Token': SLT, 'IsSession': true, 'Device': device  });
        
        // let endTimer = Date.now();
        // let validationResTime = (endTimer - startTimer)/1000+'s';
        // if(env != 'prod') console.log(`[TIMER ${getLogTime()}] Validation API Response time: ${validationResTime}`) 
        // if(env != 'prod') console.log(validationRes)
        
        let validateSuccess = async (validationType) => {
        try {
        // if(env != 'prod') console.log(validationRes);
        if (validationRes.ResponseStatus === 0) {
            errLog(`[USER_AUTH] ${SLT}:${validationRes.Message}`);
            token = validationRes.Token;
            socketAPI = validationRes.WebSocketURL; //26-9-2022
            // socketAPI = 'ws://216.73.19.45:11000';
            // socketAPI='wss://nstream.kotaksecurities.com/'  // for testing purpose
            oneTouchBaseURL = validationRes.OneTouchBaseURL;
            // res.cookie('authToken', token);
            // res.cookie('OneTouchBaseURL_ALERT', oneTouchBaseURL);
        } else {
            let errmsg;
            if(validationType == 'validationJWT') errmsg = `Alert Request: ${req.originalUrl} [USER_AUTH] token-${token}: validationJWTAPI: ${validationJWTAPI}, ${validationRes.Message}`;
            else errmsg = `Alert Request: ${req.originalUrl} [USER_AUTH] SLT-${SLT}: validationAPI: ${validationAPI}, ${validationRes.Message}`;
            // if(env != 'prod') console.log(errmsg);
            errLog(errmsg);

            if(mode=='web')
            return res.render('error/session-timeout-web', { 
                status: 401,
                message: validationRes.Message, 
                data: {
                    theme
                } 
            });
            else
            return res.render('error/session-timeout', { 
                status: 401,
                message: validationRes.Message, 
                data: {
                    theme
                } 
            });
        }

        // Get all alerts
        // startTimer = Date.now();

        // let alertsFetched = await makeRequest(alertGetAllAPI,{ 'Authorization-Token': token });
        // let alertsFetched = await makeAlertGetAllReq(alertGetAllAPI,{ 'Authorization-Token': token, 'Device': device});

        // endTimer = Date.now();
        // if(env != 'prod') console.log(`[TIMER ${getLogTime()}] Alert Fetch API Response time: ${(endTimer - startTimer)/1000}s`)

        let auth_Token = token

        let disableBODTimeFlag = false;
        let decodedJWT = await decodeJWT(auth_Token);
        let ucc;
        if(!decodedJWT.SESSION.startsWith('N3RV3')){
            let sessionTokenDecoded = await decodeJWT(decodedJWT.SESSION);
            ucc = sessionTokenDecoded.ucc;
           if(uccArr.includes(ucc)){
                disableBODTimeFlag = false;
            }else{
                disableBODTimeFlag = true;
            }
        }
        else ucc = SLT;
        
        const currentDateTime=new Date();
        const startTime = new Date(currentDateTime.toLocaleString('en-US',  { timeZone: 'Asia/Kolkata' }));
        const [startHours, startMinutes, startSeconds] = bodStartTime.split(':').map(Number);
        startTime.setHours(startHours, startMinutes, startSeconds, 0); //BOD Start Time

        const endTime = new Date(currentDateTime.toLocaleString('en-US',  { timeZone: 'Asia/Kolkata' }));
        const [endHours, endMinutes, endSeconds] = bodTime.split(':').map(Number);
        endTime.setHours(endHours, endMinutes, endSeconds, 0)  //BOD Time
        const currentUserDateTime=new Date(currentDateTime.toLocaleString('en-US',  { timeZone: 'Asia/Kolkata' }))
        
        if(disableBODTimeFlag){
            if((currentUserDateTime.getTime()>= startTime.getTime() && currentUserDateTime <= endTime.getTime())){
                let errmsg = "Alert Request: BOD Timeout ucc:"+ucc;
                errLog(errmsg);
                return res.render('error/bod-downTime-page', { 
                    status: 401,
                    message: 'BOD Timeout',
                    data: {
                        theme,
                        mode
                    } 
                });
            } 
        } 
        
        if(env == 'dev') console.log('UCC: ',ucc);
        
        // alert 2nd flow
        let excg = query.Excg;
        let excgTokenOrSymbolName = query.Token;
        let urlContract;
        let secondFlowError = false;

        if(excg && excgTokenOrSymbolName){
            // let symbol;
            // if(excg.toLowerCase() == 'nse_cm') symbol = excgTokenOrSymbolNameMap.get('NSECM_'+excgTokenOrSymbolName.toUpperCase());
            // else if(excg.toLowerCase() == 'nse_fo') symbol = excgTokenOrSymbolNameMap.get('NSEFO_'+excgTokenOrSymbolName);
            // else if (excg.toLowerCase() == 'cde_fo') symbol = excgTokenOrSymbolNameMap.get('NSECD_'+excgTokenOrSymbolName);

            let trade;
            let expiry;
            let month;
            let expiryTag;
            if(excg.toLowerCase() == 'nse_cm') {
                value = excgTokenOrSymbolNameMap.get('NSECM_'+excgTokenOrSymbolName.toUpperCase());
                if(value){
                    trade = {
                        T: "NSE",
                        F: +value[0] < 0 ? value[2] : value[3],
                        ET: +value[0],
                        L: +value[5],
                        name: value[1],
                        SRS: +value[0] < 0 ? value[8] : value[2]
                    }
                }
            }
            else if(excg.toLowerCase() == 'nse_fo') {
                value = excgTokenOrSymbolNameMap.get('NSEFO_'+excgTokenOrSymbolName);
                if(value){
                    expiry = getCustomDateforAll(value[4]).fullDate;
                    month = getCustomDateforAll(value[4]).month;
    
                    //to set weekly and monthly expiry tag
                    let year = new Date(value[4]).getFullYear();
                    let futMapKey = value[3]+'_NSEFO'+'_'+month+year;
    
                    if(futFOExpDictionary.has(futMapKey)) {
                        let savedExpiry = futFOExpDictionary.get(futMapKey);
                        if(savedExpiry == expiry) expiryTag = 'M';
                        else expiryTag = 'W';
                    }
                    else {
                        expiryTag = 'L';
                    }

                    let S;
                    if(+value[5] > 0) S = +value[5];

                    trade = {
                        T: "NFO",
                        ET: +value[0],
                        S,
                        I: value[6]?.replace(/(\r\n|\n|\r)/gm, ''),
                        L: +value[9],
                        E: expiry,
                        TG: expiryTag,
                        name: value[3]
                    }
                }
            }
            // else if (excg.toLowerCase() == 'cde_fo') {
            //     value = excgTokenOrSymbolNameMap.get('NSECD_'+excgTokenOrSymbolName);
            //     if(value){
            //         expiry = getCustomDateforAll(value[4]).fullDate;
            //         month = getCustomDateforAll(value[4]).month;
    
            //         //to set weekly and monthly expiry tag
            //         let year = new Date(value[4]).getFullYear();
            //         let futMapKey = value[3]+'_NSECD'+'_'+month+year;
            //         if(futCDExpDictionary2.has(futMapKey)) {
            //             let savedExpiry = futCDExpDictionary2.get(futMapKey);
            //             if(savedExpiry == expiry) expiryTag = 'M';
            //             else expiryTag = 'W';
            //         }
            //         else {
            //             expiryTag = 'L';
            //         }

            //         let S;
            //         if(+value[5] > 0) S = +value[5];
    
            //         trade = {
            //             T: "NCD",
            //             ET: +value[0],
            //             S,
            //             I: value[6]?.replace(/(\r\n|\n|\r)/gm, ''),
            //             L: +value[9],
            //             E: expiry,
            //             TG: expiryTag,
            //             name: value[3]
            //         }
            //     }
            // }
            else if(excg.toLowerCase() == 'bse_cm') {
                value = excgTokenOrSymbolNameMap.get('BSECM_'+excgTokenOrSymbolName.toUpperCase());
                if(value){
                    trade = {
                        T: "BSE",
                        F: +value[0] < 0 ? value[2] : value[3],
                        ET: +value[0],
                        L: +value[5],
                        name: value[1],
                        SRS: +value[0] < 0 ? value[8] : value[2]
                    }
                }
            }
            else if(excg.toLowerCase() == 'bse_fo') {
                value = excgTokenOrSymbolNameMap.get('BSEFO_'+excgTokenOrSymbolName);
                if(value){
                    expiry = getCustomDateforAll(value[4]).fullDate;
                    month = getCustomDateforAll(value[4]).month;
    
                    //to set weekly and monthly expiry tag
                    let year = new Date(value[4]).getFullYear();
                    let futMapKey = value[3]+'_BSEFO'+'_'+month+year;
    
                    if(futFOExpDictionary.has(futMapKey)) {
                        let savedExpiry = futFOExpDictionary.get(futMapKey);
                        if(savedExpiry == expiry) expiryTag = 'M';
                        else expiryTag = 'W';
                    }
                    else {
                        expiryTag = 'L';
                    }

                    let S;
                    if(+value[5] > 0) S = +value[5];
                    
                    trade = {
                        T: "BFO",
                        ET: +value[0],
                        S,
                        I: value[6] ? value[6]?.replace(/(\r\n|\n|\r)/gm, '') : 'XX',
                        L: +value[9],
                        E: expiry,
                        TG: expiryTag,
                        name: value[3]
                    }
                }
            }
            else if(excg.toLowerCase() == 'mcx_fo') {
                value = excgTokenOrSymbolNameMap.get('MCX_'+excgTokenOrSymbolName);
                if(value){
                    expiry = getCustomDateforAll(value[54]).fullDate;
                    month = getCustomDateforAll(value[54]).month;
    
                    //to set weekly and monthly expiry tag
                    let year = new Date(value[54]).getFullYear();
                    let futMapKey = value[6]+'_MCX'+'_'+month+year;
    
                    if(futMCXExpDictionary.has(futMapKey)) {
                        let savedExpiry = futMCXExpDictionary.get(futMapKey);
                        if(savedExpiry == expiry) expiryTag = 'M';
                        else expiryTag = 'W';
                    }
                    else {
                        expiryTag = 'L';
                    }

                    let S;
                    if(+value[55] > 0) S = +value[55];
                    
                    trade = {
                        T: "MCX",
                        ET: +value[5],
                        S,
                        I: value[56] ? value[56]?.replace(/(\r\n|\n|\r)/gm, '') : 'XX',
                        L: +value[20],
                        E: expiry,
                        TG: expiryTag,
                        name: value[6]
                    }
                }
            }

            // if(isNaN(excgTokenOrSymbolName)){
            //     trade = allTrades[symbol]?.find(o=>(o.fullName).toUpperCase() == (excgTokenOrSymbolName).toUpperCase());
            // }
            // else{
            //     trade = allTrades[symbol]?.find(o=>o.exchangeToken == excgTokenOrSymbolName);
            // }
            urlContract = trade;
        }
        if(((excg || excgTokenOrSymbolName) && !urlContract) || (excg && excg.toLowerCase() == 'cde_fo')){
            secondFlowError = true;
        }

        if(secondFlowError){
            infoLog(path, 'SCRIP_INFO_PAGE', `${ucc}|${device}|Error: Invalid exchange or exchange token`);
            if(mode=='web')
            return res.render('error/no-positions-web', { 
                status: 404,
                message: 'Positions not found', 
                data: {
                    theme,
                    path,
                } 
            });
            else
            return res.render('error/no-positions', { 
                status: 404,
                message: 'Positions not found', 
                data: {
                    theme,
                    path,
                }
            });
        }
        
        // if(env != 'prod') console.log(urlContract);

        if(urlContract) infoLog(path, 'SCRIP_INFO_PAGE', `${ucc}|${excg}|${excgTokenOrSymbolName.toLowerCase()}|${device}|Success`);
        else infoLog(path, 'HOME_PAGE', `${ucc}|${device}|Success`);

        // const end = Date.now();
        // if(env != 'prod') console.log(`[ROOT_ROUTE ${getLogTime()}] Route time: ${(end - start)/1000}s`) 

        // alerts api's
        const alertNEOURL = process.env.API_ALERT_NEOURL;
        const alertGetAllAPI = oneTouchBaseURL + process.env.API_ALERT_GETALL;
        const alertGetMaxAlertAPI = oneTouchBaseURL + process.env.API_ALERT_GETMAXALERT;
        const alertGetSpecificAPI = oneTouchBaseURL + process.env.API_ALERT_GETSPECIFIC;
        const alertAddAPI = oneTouchBaseURL + process.env.API_ALERT_ADD;
        const alertDeleteAPI = oneTouchBaseURL + process.env.API_ALERT_DELETE;
        const alertEditAPI = oneTouchBaseURL + process.env.API_ALERT_EDIT;
        const alertGetReadCount = oneTouchBaseURL + process.env.API_ALERT_GETREADCOUNT;
        const alertSaveReadCount = oneTouchBaseURL + process.env.API_ALERT_SAVEREADCOUNT;
        
        res.render('index', { 
            status: 200,
            message: 'Success',
            initialParams: {
                cacheVersion,
                theme,
                mode,
                device,
                path,
                CDN: process.env.CDN,
                env,
                queryCookieEnabled,
                prod_env,
                api:{
                    alertNEOURL,
                }
            },
            data: encryptPayload({
            // data: {
                // credentials: { 
                //     SLT,
                //     token
                // }, 
                api: {
                    alertNEOURL,
                    socketAPI, 
                    validationAPI, 
                    errLogFolder,
                    alertGetAllAPI,
                    alertGetMaxAlertAPI,
                    alertGetSpecificAPI,
                    alertAddAPI,
                    alertDeleteAPI,
                    alertEditAPI,
                    alertGetReadCount,
                    alertSaveReadCount,
                    marketStartFO,
                    marketCloseFO,
                },
                cache: {
                    // exchange,
                    // allTrades,
                    // alertsFetched,
                    // getMaxAlertRes,
                    // MaxAlerts,
                    // UtilisedAlerts,
                    // alertTokensCM,
                    // alertTokensFO,
                    // alertTokensCD,
                    urlContract,
                    cacheVersion,
                    cacheVersionPath,
                    ucc,
                },
                theme,
                mode,
                device,
                path,
                env,
                CDN: process.env.CDN,
            // },
            }),
            // shifted credentials from data to prevent render inside inspect element 7/12/2022 parth
            credentials: encryptPayload({
            // credentials: { 
                SLT,
                token,
                decodedJWT,
            // },
            }),
            encryptionKey: process.env.ENCRYPTION_SECRET_KEY,
        });

        errLog('Alert SLT page loaded: '+SLT);
        } catch (error) {
            errLog('Error occured in alert validateSuccess: '+error);
        }
        }

    } catch (err) {
        // if(env != 'prod') console.log(`[Exception : ${getLogTime()}] ${err.message}`);
        
    //    errLog("Exception : "+ err.toString());

        let errmsg = `Alert Request: ${req.originalUrl} [SERVER_CRASH] ${err.message}`;
        // if(env != 'prod') console.log(errmsg);
        errLog(errmsg);
        try {
            if(mode=='web')
            return res.render('error/session-timeout-web', { 
                status: 401,
                message: '',
                data: {
                    theme
                } 
            });
            else
            return res.render('error/session-timeout', { 
                status: 401,
                message: '',
                data: {
                    theme
                } 
            });
        } catch (error) {
            errLog(error.message);
        }
       
    }
}

exports.instaHome = async (req, res) => {
    let path = 'insta';
    // const start = Date.now();

    // if(env != 'prod') console.log('req: ',req, 'res: ', res);
    // let logreq = JSON.stringify(req);
    // let logres = JSON.stringify(res);
    // if(env != 'prod') console.log(logreq);

    // errLog("Requested URL: "+ stringify(req) + ",\nResponse : "+ stringify(res));

    let theme= "";

    try {
        writeUserLandingsToHealthJson(getWorkerName(), 'INSTATRADE');
        let token = '';
        let oneTouchBaseURL;
        let cookieIndex;
        req.rawHeaders.forEach((value,index)=>{
            if(value.toLowerCase()=='cookie') cookieIndex = index;
        })
        let cookies;
        if(cookieIndex!=-1){
            cookies=req.rawHeaders[cookieIndex+1]
        }
    
        if (cookies) {
            if (env == 'dev') console.log(`Cookies received: ${cookies}`)
            const cookiesArr = cookies.split('; ').forEach(cookie => {
                const cookieArr = cookie.split("=")
                const key = cookieArr[0];
                const value = cookieArr[1];

                if(key == 'authToken') token = value
                else if(key == 'OneTouchBaseURL_INSTA') oneTouchBaseURL = decodeURIComponent(value)
                
                res.setHeader("set-cookie",[`${key}=${value};${cookieSecurity}`])
            })
        }
        // deleting following cookies
        res.clearCookie('authToken',{path: '/'})
        res.clearCookie('authToken',{path: '/insta'})
        res.clearCookie('OneTouchBaseURL_INSTA',{path: '/'})
        res.clearCookie('OneTouchBaseURL_INSTA',{path: '/insta'})
        
        let query = getQueryWithCookieFallback(req, res);
        let SLT = query?.SLT;
        let queryArr = Object.keys(query)
        let requiredArr = ['SLT','Theme','Mode','Flag','rh'];
        errLog('Insta SLT request received: '+SLT);
        theme = query?.Theme;
        theme = theme?.toLowerCase();
        let mode = query?.Mode; 
        mode = mode?.toLowerCase();
        device = mode == 'web' ? mode.toUpperCase() : 'MOBILE';

        let regex = /[^a-zA-Z0-9@_-]/g;

        let queryErrFlag = false;
        Object.keys(req.query).forEach(key => {
            if(!requiredArr.includes(key) && !queryErrFlag) queryErrFlag = true;
        });

        if(!queryErrFlag) {
            queryArr.forEach(key => {
                if((key == 'rh' && query.rh?.match(regex)) || (key == 'Flag' && query.Flag?.match(regex)) || (key == 'Excg' && query.Excg?.match(regex)) || (key == 'Token' && query.Token?.match(regex))) queryErrFlag = true;
            });
        }
        
        if (!SLT || !theme || queryErrFlag) {
            let errmsg = "Insta Request: "+req.originalUrl +', '+ SLT +': one or more url values are missing.';
            // if(env != 'prod') console.log(errmsg)
           errLog(errmsg);
            if(mode=='web')
            return res.render('error/session-timeout-web', { 
                status: 401,
                message: 'Session Timeout',
                data: {
                    theme
                }
            });
            else
            return res.render('error/session-timeout', { 
                status: 401,
                message: 'Session Timeout',
                data: {
                    theme
                }
            });
        }

        if (
            SLT.match(regex) ||
            theme.match(regex) ||
            mode.match(regex)
        ) {
            let errmsg = "Insta Request: "+req.originalUrl +', '+ SLT +'one or more invalid values in the url.';
            // if(env != 'prod') console.log(errmsg);
           errLog(errmsg);
            if(mode=='web')
            return res.render('error/session-timeout-web', { 
                status: 401,
                message: 'Session Timeout',
                data: {
                    theme
                } 
            });
            else
            return res.render('error/session-timeout', { 
                status: 401,
                message: 'Session Timeout',
                data: {
                    theme
                } 
            });
        }

        const validationAPI = process.env.API_VALIDATION;
        const validationJWTAPI = process.env.API_VALIDATION_JWT;

        let DeviceIP = req.headers['x-rdwr-ip'];
        if(!DeviceIP){
            DeviceIP = req.headers['x-forwarded-for']?.split(',')[0];
        }

        //chart urls
        const chartBaseUrl=process.env.API_FETCH_CHART_BASE_URL;
        const chartSearchUrl=process.env.API_FETCH_CHART_SEARCH_URL;

        const bodStartTime=process.env.BOD_START_TIME;
        const bodTime=process.env.BOD_TIME;

        let socketAPI;
        // let newSocketAPIDATA = process.env.API_INSTA_SOCKET;
        let newSocketAPIDATA;
        // let newSocketAPIDATA; // New socket named newSocketAPIDATA

        // socketAPI='ws://116.73.19.45:11000';
        // Validate User
        // let startTimer = Date.now();
        let validationRes;

        // to handle validate response delay
        let timeout = 10000;
        const timeoutPromise = new Promise((_, reject)=>{
            setTimeout(() => {
                reject(new Error('Request time out'));
            }, timeout);
        })
        const fetchPromise = fetch(validationAPI, {
            method: 'GET',
            headers: {
                'Content-Type': 'application/json', 
                'Access-Control-Allow-Origin': '*',
                'Authorization-Token': SLT,
                'IsSession': true,
                'Device': device,
                DeviceIP,
                'Platform': 'INSTA'
            }
        })
        Promise.race([fetchPromise, timeoutPromise])
            .then(async (response) => {
                validationRes = await response.json();
                validateSuccess();
                //#region commented jwt api calling as of now 03-06-2025 [parth]
                // if (validationRes.ResponseStatus == 0) validateSuccess();
                // else{
                //     // to handle validate jwt response delay
                //     let timeout = 10000;
                //     const timeoutPromise = new Promise((_, reject)=>{
                //         setTimeout(() => {
                //             reject(new Error('Request time out'));
                //         }, timeout);
                //     })
                //     const fetchPromise = fetch(validationJWTAPI, {
                //         method: 'GET',
                //         headers: {
                //             'Content-Type': 'application/json', 
                //             'Access-Control-Allow-Origin': '*',
                //             'Authorization-Token': token,
                //             'BaseUrl': oneTouchBaseURL,
                //         }
                //     })
                //     Promise.race([fetchPromise, timeoutPromise])
                //         .then(async (response) => {
                //             validationRes = await response.json();
                //             validateSuccess('validationJWT');
                //         })
                //         .catch((error)=>{
                //             errLog('Error occured in validate jwt api: '+error+', token: '+token);
                //             if(mode=='web')
                //             return res.render('error/server-error-web', { 
                //                 status: 401, 
                //                 data: {
                //                     theme
                //                 } 
                //             });
                //             else
                //             return res.render('error/server-error', { 
                //                 status: 401,
                //                 data: {
                //                     theme
                //                 } 
                //             }); 
                //         });
                // }
                //#endregion
            })
            .catch((error)=>{
                errLog('Error occured in validate api: '+error+', SLT: '+SLT);
                if(mode=='web')
                return res.render('error/server-error-web', { 
                    status: 401, 
                    data: {
                        theme
                    } 
                });
                else
                return res.render('error/server-error', { 
                    status: 401,
                    data: {
                        theme
                    } 
                });
            });
        // let validationRes = await makeRequest(validationAPI, { 'Authorization-Token': SLT, 'IsSession': true, 'Device': device  });
        
        // let endTimer = Date.now();
        // let validationResTime = (endTimer - startTimer)/1000+'s';
        // if(env != 'prod') console.log(`[TIMER ${getLogTime()}] Validation API Response time: ${validationResTime}`) 
        

               // ReValidate Logic 
            //    const reValidationResponse = await fetch(reValidationAPI, {
            //     method: 'GET',
            //     headers: {
            //         'Content-Type': 'application/json',
            //         'Access-Control-Allow-Origin': '*',
            //         'Authorization-Token': SLT,
            //         'IsSession': true,
            //         'Device': device,
            //     },
            // });

            // if (reValidationResponse.status === 204) {
            //     // If revalidation status code is 204 (NoContent), showing the session timeout page
            //     errLog('Error occured in revalidate api: '+error+', SLT: '+SLT);
            //     if (mode === 'web') {
            //         return res.render('error/session-timeout-web', {
            //             status: 401,
            //             message: 'Session Timeout',
            //             data: {
            //                 theme,
            //             },
            //         });
            //     } else {
            //         return res.render('error/session-timeout', {
            //             status: 401,
            //             message: 'Session Timeout',
            //             data: {
            //                 theme,
            //             },
            //         });
            //     }
            // }

        let validateSuccess = async (validationType) => {
        // if(env != 'prod') console.log(validationRes);
        try {
        if (validationRes.ResponseStatus === 0) {
            errLog(`[USER_AUTH] ${SLT}:${validationRes.Message}`);
            token = validationRes.Token;
            socketAPI = validationRes.WebSocketURL; //26-9-2022
            newSocketAPIDATA = validationRes.InstaSocketURL;
            // newSocketAPIDATA = validationRes.InstaSocketURL; //25-9-2023 Insta Socket for positions and Orders for dyanamic - Vikas

            // socketAPI = 'ws://216.73.19.45:11000';
            // socketAPI='wss://nstream.kotaksecurities.com/'  // for testing UAT purpose
            // socketAPI='wss://nstream.kotaksecurities.com/insta'  // for testing purpose cug socket
            //    socketAPI='wss://nuatinsta.kotaksecurities.com/'  // for testing purpose uat socket
            oneTouchBaseURL = validationRes.OneTouchBaseURL;
            // res.cookie('authToken', token);
            // res.cookie('OneTouchBaseURL_INSTA', oneTouchBaseURL);
            // console.log(validationRes);
        } else {
            let errmsg;
            if(validationType == 'validationJWT') errmsg = `Insta Request: ${req.originalUrl}, [USER_AUTH] token-${token}: validationJWTAPI: ${validationJWTAPI}, ${validationRes.Message}`;
            else errmsg = `Insta Request: ${req.originalUrl} [USER_AUTH] SLT-${SLT}: validationAPI: ${validationAPI}, ${validationRes.Message}`;
            // if(env != 'prod') console.log(errmsg);
            errLog(errmsg);

            if(mode=='web')
            return res.render('error/server-error-web', { 
                status: 401,
                message: validationRes.Message, 
                data: {
                    theme
                } 
            });
            else
            return res.render('error/server-error', { 
                status: 401,
                message: validationRes.Message, 
                data: {
                    theme
                } 
            });
        }

         //initialisation
         let auth_Token = token

         let decodedJWT = await decodeJWT(auth_Token);


         let disableMarketHrsflag = false;
         let ucc;
         if(!decodedJWT.SESSION.startsWith('N3RV3')){
             let sessionTokenDecoded = await decodeJWT(decodedJWT.SESSION);
            //  console.log(sessionTokenDecoded, "sessionTokenDecoded");
             ucc = sessionTokenDecoded.ucc;
            //  console.log(ucc);

            // let uccArr = ["YYGJX", "Z9UND", "YQ7OQ", "YNK3H","X1RJU", "YI1LK","ABCXYZ16"];
   
            if(uccArr.includes(ucc)){
               disableMarketHrsflag = true;
            //    console.log(disableMarketHrsflag);
            } else {
                disableMarketHrsflag = false;
            }
         }
         else ucc = SLT;

         if(env == 'dev') console.log('UCC: ',ucc);
        
        const currentDateTime=new Date();
        const startTime = new Date(currentDateTime.toLocaleString('en-US',  { timeZone: 'Asia/Kolkata' }));
        const [startHours, startMinutes, startSeconds] = bodStartTime.split(':').map(Number);
        startTime.setHours(startHours, startMinutes, startSeconds, 0); //BOD Start Time

        const endTime = new Date(currentDateTime.toLocaleString('en-US',  { timeZone: 'Asia/Kolkata' }));
        const [endHours, endMinutes, endSeconds] = bodTime.split(':').map(Number);
        endTime.setHours(endHours, endMinutes, endSeconds, 0)  //BOD Time
        const currentUserDateTime=new Date(currentDateTime.toLocaleString('en-US',  { timeZone: 'Asia/Kolkata' }))
        
        if(!disableMarketHrsflag){
            if((currentUserDateTime.getTime()>= startTime.getTime() && currentUserDateTime <= endTime.getTime())){
                let errmsg = "Insta Request: BOD Timeout ucc:"+ucc;
                errLog(errmsg);
                return res.render('error/bod-downTime-page', { 
                    status: 401,
                    message: 'BOD Timeout',
                    data: {
                        theme,
                        mode
                    } 
                });
            } 
        } 


        // Get Positions
        let position
        let positionToken;
        let tokensCM = [];
        let tokensFO = [];
        let tokensBSE = [];
        let tokensCD = [];
        let tokensBSEFO = [];
        let tokensBSECM = [];
        let tokensMCX = [];
        let positionsFetched = [];
        
        // startTimer = Date.now();
        // positionsFetched = await makeRequest(fetchPositionsAPI , {
        //     'Authorization-Token': token,
        //     'Device': device,
        // });
        // console.log(positionsFetched);
        // positionsFetched=positionsFetched.list_Positions
        // if(env=='dev')
        // positionsFetched=[
        //     {
        //         "Segment": "NSEFO",
        //         "Token": 144601,
        //         "Qty": 100000, 
        //         "Lots": 10,
        //         "Direction": "BUY",
        //         "Price": 1225.23,
        //         "Time": "24-Apr-2023 13:26:24",
        //         "RealisedPnL": 1225.23,
        //     },
        
        // ]
        // endTimer = Date.now();
        // if(env != 'prod') console.log(`[TIMER ${getLogTime()}] Fetch API Response time: ${(endTimer - startTimer)/1000}s`) 
        
        // Get trades
        let trades = getInstaTrades(positionsFetched);
        // Get cash tokens
        const positionTokens = {};
        const positionsArray = Object.keys(trades);

        try {
            //spotToken = -999,-888 etc available in spotTokens array
            positionsArray.forEach(position => {
                positionTokens[position] = {
                    token: +spotTokens[position]
                }
                                
            });
        } catch (error) {
            if(env != 'prod') console.log("Error occured in Stockcontroller while setting spottoken:",error);
        }
       
        // NIFTY, BANKNIFTY or Alphabetical order
        
        if (positionsArray.indexOf('NIFTY') >= 0) {
            positionToken = positionTokens['NIFTY'].token;
            position = 'NIFTY';
        } else if (positionsArray.indexOf('BANKNIFTY') >=0 ) {
            positionToken = positionTokens['BANKNIFTY'].token;
            position = 'BANKNIFTY';
        } else if (positionsArray.indexOf('FINNIFTY') >=0 ) {
            positionToken = positionTokens['FINNIFTY'].token;
            position = 'FINNIFTY';
        } else if (positionsArray.indexOf('NIFTYNEXT50') >=0 ) {
            positionToken = positionTokens['NIFTYNEXT50'].token;
            position = 'NIFTYNXT50';
        }
        else if (positionsArray.indexOf('SENSEX') >=0 ) {
            positionToken = positionTokens['SENSEX'].token;
            position = 'SENSEX';
        } else if (positionsArray.indexOf('BANKEX') >=0 ) {
            positionToken = positionTokens['BANKEX'].token;
            position = 'BANKEX';
        } else if (positionsArray.indexOf('FOCIT') >=0 ) {
            positionToken = positionTokens['FOCIT'].token;
            position = 'FOCIT';
        } 


        // else if(positionsArray.length){
        //     positionsArray.sort();
        //     positionToken = positionTokens[positionsArray[0]].token;
        //     position = positionsArray[0];
        // }
        //no positions 
        else{
            positionToken = '-999';
            position = 'NIFTY';
        }
        // positionsFetched.forEach(pos => {
        //     if(pos.Symbol == position){
        //         exchange = pos.Exchange;
        //     }
        // });
        
        // Add tokens and altTokens to tokensFO, tokensCD, tokensMCX, tokensCM
        if(exchange=='NSEFO')
        trades[position]?.forEach(obj => {
            obj.token ? tokensFO.push(obj.token) : '';
            obj.altToken ? tokensFO.push(obj.altToken) : '';
        });
        else if(exchange=='NSECD')
        trades[position]?.forEach(obj => {
            obj.token ? tokensCD.push(obj.token) : '';
            obj.altToken ? tokensCD.push(obj.altToken) : '';
        });
        else if(exchange=='MCX')
        trades[position]?.forEach(obj => {
            obj.token ? tokensMCX.push(obj.token) : '';
            obj.altToken ? tokensMCX.push(obj.altToken) : '';
        });
        else if(exchange=='NSECM')
        trades[position]?.forEach(obj => {
            obj.token ? tokensCM.push(obj.token) : '';
            obj.altToken ? tokensCM.push(obj.altToken) : '';
        });
        else if(exchange=='BSEFO')
            trades[position]?.forEach(obj => {
                obj.token ? tokensBSE.push(obj.token) : '';
                obj.altToken ? tokensBSE.push(obj.altToken) : '';
            });
        else if(exchange=='BSECM')
                trades[position]?.forEach(obj => {
                    obj.token ?  tokensBSECM.push(obj.token) : '';
                    obj.altToken ?  tokensBSECM.push(obj.altToken) : '';
                });
        
        else if(exchange=='BSECM')
            trades[position]?.forEach(obj => {
                obj.token ? tokensBSECM.push(obj.token) : '';
                obj.altToken ? tokensBSECM.push(obj.altToken) : '';
        });
        else if(exchange=='BSEFO')
            trades[position].forEach(obj => {
                obj.token ? tokensBSEFO.push(obj.token) : '';
                obj.altToken ? tokensBSEFO.push(obj.altToken) : '';
            });

        // const end = Date.now();
        // if(env != 'prod') console.log(`[ROOT_ROUTE ${getLogTime()}] Route time: ${(end - start)/1000}s`) 

         // Insta 2nd Journey
            const bseSymbolsArray = ['SENSEX', 'BANKEX', 'FOCIT']
            const nseSymbolsArray = ['NIFTY 50', 'NIFTY BANK', 'NIFTY FIN SERVICE', 'NIFTY MID SELECT']
            let excg;
            let excgTokenOrSymbolName;

            if (query.Excg && query.Token) {
                query.Token= query.Token.toUpperCase()
                if (query.Excg.toLowerCase() == 'nse_cm') {
                    if (nseSymbolsArray.indexOf(query.Token) != -1) {
                        excg = query.Excg;
                        excgTokenOrSymbolName = query.Token
                    } else {
                        excg = 'nse_cm';
                        excgTokenOrSymbolName = 'NIFTY 50'
                    }
                } else if (query.Excg.toLowerCase() == 'bse_cm') {
                    if (bseSymbolsArray.indexOf(query.Token) != -1) {
                        excg = query.Excg;
                        excgTokenOrSymbolName = query.Token
                    } else {
                        excg = 'nse_cm';
                        excgTokenOrSymbolName = 'NIFTY 50'
                    }
                } else {
                    excg = 'nse_cm';
                    excgTokenOrSymbolName = 'NIFTY 50'
                }
            }
     
         let secondFlowError = false;
         let secondFlowInsta = false;

         if(excg && excgTokenOrSymbolName){
            if(excg.toLowerCase() == 'nse_cm') {
                value = excgTokenOrSymbolNameMap.get('NSECM_'+excgTokenOrSymbolName.toUpperCase());
                if(value){
                    secondFlowInsta = true;
                    positionToken = value[0]
                    position = value[1]
                }
            }else if(excg.toLowerCase() == 'bse_cm'){
                value = excgTokenOrSymbolNameMap.get('BSECM_'+excgTokenOrSymbolName.toUpperCase());
                if(value){
                    secondFlowInsta = true;
                    positionToken = value[0]
                    position = value[1]
                }
            }

        }
        if((excg || excgTokenOrSymbolName) && !position){
            secondFlowError = true;
        }

        if(secondFlowError){
            infoLog(path, 'SCRIP_INFO_PAGE', `${ucc}|${device}|Error: Invalid exchange or exchange token`);
            if(mode=='web')
            return res.render('error/no-positions-web', { 
                status: 404,
                message: 'Positions not found', 
                data: {
                    theme,
                    path,
                } 
            });
            else
            return res.render('error/no-positions', { 
                status: 404,
                message: 'Positions not found', 
                data: {
                    theme,
                    path,
                }
            });
        }
     
        // if(env == 'prod') errLog('SLT: '+SLT+', Validation Time: '+validationResTime);
        const reValidationAPI = oneTouchBaseURL + process.env.API_REVALIDATION;
        const fetchPositionsAPI = oneTouchBaseURL + process.env.API_FETCH_INSTA_TRADES;
        const fetchOrdersAPI = oneTouchBaseURL + process.env.API_FETCH_ORDERS;
        const fetchOrderHistory = oneTouchBaseURL + process.env.API_FETCH_ORDER_HISTORY;
        const fetchOrderPlacement = oneTouchBaseURL + process.env.API_FETCH_ORDER_PLACEMENT;
        const fetchOrderCancel = oneTouchBaseURL + process.env.API_FETCH_ORDER_CANCEL;
        const fetchOrderModify = oneTouchBaseURL + process.env.API_FETCH_ORDER_MODFIY;
        const segmentCheckAPI = oneTouchBaseURL + process.env.API_FETCH_SEGMENT_CHECK;
        const marginCalAPI = oneTouchBaseURL + process.env.API_MARGIN_CAL; //required margin
        const brokerageAPI = oneTouchBaseURL + process.env.API_BROKERAGE; //brokerage api
        // const segmentLoginLink = oneTouchBaseURL + process.env.API_SEGMENT_LOGIN_LINK; //segment login link

        // Available margin API
        const fetchAvailableMargin = oneTouchBaseURL + process.env.API_FETCH_AVAILABLE_MARGIN;
        // for save preference checkbox
        const fetchGetPreferences = oneTouchBaseURL + process.env.API_FETCH_GET_PREFERENCES;
        const fetchSavePreferences = oneTouchBaseURL + process.env.API_FETCH_SAVE_PREFERENCES;

        // console.log('disableMarketHrsflag..................:', disableMarketHrsflag);
        res.render('index', { 
            status: 200,
            message: 'Success',
            initialParams: {
                cacheVersion,
                theme,
                mode,
                device,
                path,
                env,
                queryCookieEnabled,
                CDN: process.env.CDN,
            },
            data: encryptPayload({
            // data: {
                api: {
                    socketAPI,
                    newSocketAPIDATA, // Including the new socket in the response
                    validationAPI, 
                    reValidationAPI,
                    fetchPositionsAPI,
                    fetchOrdersAPI,
                    errLogFolder,
                    fetchOrderHistory,
                    fetchOrderPlacement,
                    fetchOrderCancel,
                    fetchOrderModify,
                    segmentCheckAPI,    //added by Ankit on 24122023
                    fetchAvailableMargin,
                    fetchGetPreferences,
                    fetchSavePreferences,
                    marginCalAPI,
                    brokerageAPI,
                    chartBaseUrl,
                    chartSearchUrl,
                    marketStartFO,
                    marketCloseFO,
                },
                cache: {
                    position,
                    exchange,
                    positionToken,
                    tokensCM,
                    tokensBSECM,
                    tokensFO,
                    tokensBSE,
                    tokensCD,
                    tokensBSEFO,
                    tokensBSECM,
                    tokensMCX,
                    positionsFetched,
                    trades,
                    freezeLimitObj,
                    positionTokens,
                    cacheVersion,
                    disableMarketHrsflag,
                    ucc,
                    secondFlowInsta,
                    isBseEnable
                    // uccArr,
                },
                theme,
                mode,
                device,
                path,
                env,
                CDN: process.env.CDN,
            // },
             }),
            credentials: encryptPayload({
            // credentials: { 
                SLT,
                token,
                decodedJWT,
            // },
            }),
            encryptionKey: process.env.ENCRYPTION_SECRET_KEY,
        }); 

        errLog('Insta SLT page loaded: '+SLT);
        } catch (error) {
            errLog('Error occured in insta validateSuccess: '+error);
        }
        }

    } catch (err) {
        // if(env != 'prod') console.log(`[Exception : ${getLogTime()}] ${err.message}`);
        // return res.render('index', { 
        //     status: 500,
        //     message: 'Something went wrong',
        //     data: {
        //         theme
        //     } 
        // });
        
        // errLog("Exception : "+ err.toString());

        let errmsg = `Insta Request: ${req.originalUrl} [SERVER_CRASH] ${err.message}`;
        // if(env != 'prod') console.log(errmsg);
        errLog(errmsg);
        try {
            if(mode=='web')
            return res.render('error/session-timeout-web', { 
                status: 401,
                message: '',
                data: {
                    theme
                } 
            });
            else
            return res.render('error/session-timeout', { 
                status: 401,
                message: '',
                data: {
                    theme
                } 
            });
        } catch (error) {
            errLog(error.message);
        }
       
    }
}

exports.strategybotHome = async (req, res) => {
    let path = 'strategybot';
    // const start = Date.now();

    // console.log('req: ',req, 'res: ', res);
    // let logreq = JSON.stringify(req);
    // let logres = JSON.stringify(res);
    // console.log(logreq);

    // errLog("Requested URL: "+ stringify(req) + ",\nResponse : "+ stringify(res));

    let theme= "";
    let BT_path;
    try {
        writeUserLandingsToHealthJson(getWorkerName(), 'STRATEGY');
        // let legsAddedLimit = prod_env == 'prod' ? 12 : 24;
        let legsAddedLimit=12;
        let newMarginOldFormula = false
        let token = '';
        let oneTouchBaseURL;
        let oneTouchBacktestingURL;
        let cookieIndex;
        req.rawHeaders.forEach((value,index)=>{
            if(value.toLowerCase()=='cookie') cookieIndex = index;
        })
        let cookies;
        if(cookieIndex!=-1){
            cookies=req.rawHeaders[cookieIndex+1]
        }
    
        if (cookies) {
            if (env == 'dev') console.log(`Cookies received: ${cookies}`)
            const cookiesArr = cookies.split('; ').forEach(cookie => {
                const cookieArr = cookie.split("=")
                const key = cookieArr[0];
                const value = cookieArr[1];

                if(key == 'authToken') token = value
                else if(key == 'OneTouchBaseURL_BOT') oneTouchBaseURL = decodeURIComponent(value)
                
                res.setHeader("set-cookie",[`${key}=${value};${cookieSecurity}`])
            })
        }
        // deleting following cookies
        res.clearCookie('authToken',{path: '/'})
        res.clearCookie('authToken',{path: '/strategybot'})
        res.clearCookie('OneTouchBaseURL_BOT',{path: '/'})
        res.clearCookie('OneTouchBaseURL_BOT',{path: '/strategybot'})
        
        let isBseEnable = process.env.isBseEnable;
        let isMcxEnable = process.env.isMcxEnableForBOT;
        
        let query = getQueryWithCookieFallback(req, res);
        let queryArr = Object.keys(query)
        let requiredArr = ['SLT','Theme','Mode','Flag','rh','Symbol','Basket','Path','Excg'];
        let SLT = query?.SLT;
        errLog('Strategybot SLT request received: '+SLT);
        theme = query?.Theme;
        theme = theme?.toLowerCase();
        let state=query?.state;
        //changed mode condition 4-1-2023 parth
        let mode = query?.Mode; 
        mode = mode?.toLowerCase();
        let urlSymbol = query.Symbol;
        let basketID = query.Basket;
        let urlExchg = query?.Excg?.toUpperCase();
        BT_path = query?.Path;

        device = mode == 'web' ? mode.toUpperCase() : 'MOBILE';

        let regex = /[^a-zA-Z0-9@_-]/g;

        let queryErrFlag = false;
        Object.keys(req.query).forEach(key => {
            if(!requiredArr.includes(key) && !queryErrFlag) queryErrFlag = true;

        });

        if(!queryErrFlag) {
            queryArr.forEach(key => {
                if((key == 'rh' && query.rh?.match(regex)) || (key == 'Flag' && query.Flag?.match(regex)) || (key == 'Excg' && query.Excg?.match(regex)) || (key == 'Token' && query.Token?.match(regex))) queryErrFlag = true;
            });
        }
        
        if (!SLT || !theme || queryErrFlag) {
            let errmsg = "Strategybot Request: "+ req.originalUrl +', '+ SLT +': one or more url values are missing.';
            // if(env != 'prod') console.log(errmsg);
            errLog(errmsg);
            if(mode=='web')
            return res.render('error/session-timeout-web', { 
                status: 401,
                message: 'Session Timeout',
                data: {
                    theme
                }
            });
            else
            return res.render('error/session-timeout', { 
                status: 401,
                message: 'Session Timeout',
                data: {
                    theme
                }
            });
        }

        if (
            SLT.match(regex) ||
            theme.match(regex) ||
            mode.match(regex)
        ) {
            let errmsg = "Strategybot Request: "+ req.originalUrl +', '+ SLT +'one or more invalid values in the url.';
            // if(env != 'prod') console.log(errmsg);
            errLog(errmsg);
            if(mode=='web')
            return res.render('error/session-timeout-web', { 
                status: 401,
                message: 'Session Timeout',
                data: {
                    theme
                } 
            });
            else
            return res.render('error/session-timeout', { 
                status: 401,
                message: 'Session Timeout',
                data: {
                    theme
                } 
            });
        }

        if(BT_path){
           if(BT_path.toLowerCase()!= 'backtest'){
                let errmsg = "Strategybot Request: "+ req.originalUrl +', '+ SLT +'one or more invalid values in the url.';
                errLog(errmsg);
                if(mode=='web')
                return res.render('error/session-timeout-web', { 
                    status: 401,
                    message: 'Session Timeout',
                    data: {
                        theme
                    } 
                });
                else
                return res.render('error/session-timeout', { 
                    status: 401,
                    message: 'Session Timeout',
                    data: {
                        theme
                    } 
                });
           }
        }

        let urlSymbolFlag = false;
        const getbasketapi = process.env.API_GET_BASKET;
        let basketValues;
        let basketIDFlag = false;
        let basketsessiontimeout = false;
        let isBacktestPathFlag = false;

        let journey = 'HOME_PAGE'
        if(urlSymbol) journey = 'SCRIP_INFO_PAGE'

        // const socketAPI = process.env.API_SOCKET;
        //const validationAPI = process.env.API_VALIDATION;
         const validationAPI = basketID ? process.env.API_GET_BASKET : process.env.API_VALIDATION;
        const validationJWTAPI = process.env.API_VALIDATION_JWT;
        // const waitListAPI = process.env.API_WAITLIST;
        // const waitListInternalAPI = process.env.API_WAITLIST_INTERNAL;
        let DeviceIP = req.headers['x-rdwr-ip'];
        if(!DeviceIP){
            DeviceIP = req.headers['x-forwarded-for']?.split(',')[0];
        }

        const bodFO = process.env.BOD_TIME;

        const fundsCMexchgToken = process.env.FUNDS_CM_EXCHG;
        const bodStartTime=process.env.BOD_START_TIME;
        const bodTime=process.env.BOD_TIME;
       
        let socketAPI;
        let strategySocketAPI;
        let fastSocketAPI;

        // Validate User
        // let startTimer = Date.now();
        let validationRes;

        // to handle validate response delay
        let timeout = 10000;
        const timeoutPromise = new Promise((_, reject)=>{
            setTimeout(() => {
                reject(new Error('Request time out'));
            }, timeout);
        })
        const fetchPromise = fetch(validationAPI, {
            method: 'GET',
            headers: {
                'Content-Type': 'application/json', 
                'Access-Control-Allow-Origin': '*',
                'Authorization-Token': SLT, 
                'IsSession': true,
                'Device': device,
                'Platform': 'STRATEGY',
                DeviceIP,
                ...(basketID && {'Basket': basketID})
            }
        })
        Promise.race([fetchPromise, timeoutPromise])
            .then(async (response) => {
                validationRes = await response.json();
                // validationRes = {
                //     "ResponseStatus": 0,
                //     "Message": "Success",
                //     "ResponseData": {
                //         "BasketDetails": [{"Exchange":"NSEFO","Name":"Custom BANKNIFTY","Symbol":"NIFTY","Journey":"BACKTEST","LegInfo":
                //             [{"Lots":1,"Direction":"BUY","Expiry":"WEEKLY","OptionType":"PE", "StrikeType":"OTM-54"}],
                //             "RequiredMargin":"3699.9","FinalMargin":3699.9,"StrikeDifference":100.0,"SpotPrice":60200.4,"SpotPercChange":-0.0006,"SpotPointChange":"-3775","MaxProfit":"UNLIMITED","MaxLoss":"-110997","Breakeven":"60825,5456,546488","POP":"34%%","RiskToReward":"NA"}]
                //     },
                //     "AuthDetail": validationRes
                // }
                if (basketID) {
                    let basketDetails = validationRes.ResponseData.BasketDetails;
                    if(basketDetails.length > 1) {
                        // NIFTY, BANKNIFTY, FINNIFTY or Alphabetical order.
                        if(basketDetails.findIndex(basket => basket.Symbol == 'NIFTY') != -1){
                            basketValues = basketDetails[basketDetails.findIndex(basket => basket.Symbol == 'NIFTY')]
                        }
                        else if(basketDetails.findIndex(basket => basket.Symbol == 'BANKNIFTY') != -1){
                            basketValues = basketDetails[basketDetails.findIndex(basket => basket.Symbol == 'BANKNIFTY')]
                        }
                        else if(basketDetails.findIndex(basket => basket.Symbol == 'FINNIFTY') != -1){
                            basketValues = basketDetails[basketDetails.findIndex(basket => basket.Symbol == 'FINNIFTY')]
                        }
                        else {
                            basketDetails.sort((a, b) => {
                                const nameA = a.Symbol.toUpperCase();
                                const nameB = b.Symbol.toUpperCase();
                              
                                if (nameA < nameB) {
                                  return -1;
                                }
                                if (nameA > nameB) {
                                  return 1;
                                }
                                return 0; // names must be equal
                            });
                            basketValues = basketDetails[0];
                        }
                    }
                    else basketValues = basketDetails[0];
                    validationRes = validationRes.AuthDetail;
                    journey = basketValues.Journey == 'ANALYZER' ? 'ANALYZER_PAGE' : 'OPTION_CHAIN_PAGE';
                }
                // console.log(validationRes, "validationRes");
                // console.log(basketValues, "basketValues");
                validateSuccess();
                //#region commented jwt api calling as of now 03-06-2025 [parth]
                // if (validationRes.ResponseStatus == 0) validateSuccess();
                // else{
                //     // to handle validate jwt response delay
                //     let timeout = 10000;
                //     const timeoutPromise = new Promise((_, reject)=>{
                //         setTimeout(() => {
                //             reject(new Error('Request time out'));
                //         }, timeout);
                //     })
                //     const fetchPromise = fetch(validationJWTAPI, {
                //         method: 'GET',
                //         headers: {
                //             'Content-Type': 'application/json', 
                //             'Access-Control-Allow-Origin': '*',
                //             'Authorization-Token': token,
                //             'BaseUrl': oneTouchBaseURL,
                //         }
                //     })
                //     Promise.race([fetchPromise, timeoutPromise])
                //         .then(async (response) => {
                //             validationRes = await response.json();
                //             validateSuccess('validationJWT');
                //         })
                //         .catch((error)=>{
                //             errLog('Error occured in validate jwt api: '+error+', token: '+token);
                //             if(mode=='web')
                //             return res.render('error/session-timeout-web', { 
                //                 status: 401,
                //                 data: {
                //                     theme
                //                 } 
                //             });
                //             else
                //             return res.render('error/session-timeout', { 
                //                 status: 401,
                //                 data: {
                //                     theme
                //                 } 
                //             }); 
                //         });
                // }
                //#endregion
            })
            .catch((error)=>{
                errLog('Error occured in validate api: '+error+', SLT: '+SLT);
                if(mode=='web')
                return res.render('error/session-timeout-web', { 
                    status: 401,
                    data: {
                        theme
                    } 
                });
                else
                return res.render('error/session-timeout', { 
                    status: 401,
                    data: {
                        theme
                    } 
                }); 
            });
        
        // let validationRes = await makeRequest(validationAPI, { 'Authorization-Token': SLT, 'IsSession': true, 'Device': device  });
        
        // let endTimer = Date.now();
        // console.log(`[TIMER ${getLogTime()}] Validation API Response time: ${(endTimer - startTimer)/1000}s`) 
        // // console.log(validationRes)
    
        let validateSuccess = async (validationType) => {
        try {
        if (validationRes.ResponseStatus === 0) {
            errLog(`[USER_AUTH] ${SLT}:${validationRes.Message} Journey:${journey}`);
            token = validationRes.Token;
            socketAPI = validationRes.WebSocketURL; //26-9-2022
            strategySocketAPI = validationRes.StrategySocketURL
            // strategySocketAPI = 'ws://192.168.10.145:8008'
            // strategySocketAPI = 'ws://192.168.10.144:8008'mcx strategy socket
            fastSocketAPI = process.env.API_FAST_SOCKET
            // fastSocketAPI = 'ws://192.168.10.144:8002'
            // fastSocketAPI = "wss://nuatstream.kotaksecurities.com/fastfeed"
            // socketAPI = 'ws://216.73.19.45:11000';
            // socketAPI='wss://nstream.kotaksecurities.com/'  // for testing purpose
            oneTouchBaseURL = validationRes.OneTouchBaseURL;
            oneTouchBacktestingURL = validationRes.BacktestingURL;
            // res.cookie('authToken', token);
            // res.cookie('OneTouchBaseURL_BOT', oneTouchBaseURL);
        } else {
            let errmsg;
            if(validationType == 'validationJWT') errmsg = `Strategybot Request: ${req.originalUrl}, [USER_AUTH] token-${token}: validationJWTAPI: ${validationJWTAPI}, ${validationRes.Message}`;
            else errmsg = `Strategybot Request: ${req.originalUrl}, [USER_AUTH] SLT-${SLT}: validationAPI: ${validationAPI}, ${validationRes.Message}`;
            // if(env != 'prod') console.log(errmsg);
            errLog(errmsg);

            if(mode=='web')
            return res.render('error/session-timeout-web', { 
                status: 401,
                message: validationRes.Message, 
                data: {
                    theme
                } 
            });
            else
            return res.render('error/session-timeout', { 
                status: 401,
                message: validationRes.Message, 
                data: {
                    theme
                } 
            });
        } 

        // let waitlistDetails =  await makeRequest(waitListInternalAPI , {
        //     'Authorization-Token': token,
        //     'Device': device,
        //     'Insert': false,
        // });

        // waitlistDetails = {
        //     "UCC": "ABCXD",
        //     "Device": "WEB",
        //     "Message": "UNAVAILABLE",
        //     "Number": 786,
        //     "Register": "07-Jun-2024 15:34:00"
        // }

        // let wlMessage = waitlistDetails.Message
        // let wlNumber = waitlistDetails.Number

        let SBACCESS = process.env.SBACCESS;
        let wlUsrchk;
        // if (wlMessage == 'UNAVAILABLE') {
        //     wlUsrchk = false;
        //     infoLog(path, 'WAITLIST_LOGIN', `${waitlistDetails.UCC}|UNREGISTERED|${device}|-1`);
        // }
        // else {
        //     wlUsrchk = wlNumber <= SBACCESS;
        //     infoLog(path, 'WAITLIST_LOGIN', `${waitlistDetails.UCC}|REGISTERED|${device}|${wlNumber}`);
        // }

        // if(!wlUsrchk){
        //     return res.render('index-wl', { 
        //         status: 200,
        //         message: 'Success',
        //         data: {
        //             api: {
        //                 waitListAPI,
        //             },
        //             wlMessage,
        //             wlNumber,
        //             mode,
        //             device,
        //             path,
        //             env,
        //         },
        //         credentials: { 
        //             SLT,
        //             token,
        //         },
        //     });
        // }

        let disableBODTimeFlag = false;
        let ucc;
        let decodedJWT = await decodeJWT(token);
        if(!decodedJWT.SESSION.startsWith('N3RV3')){
            let sessionTokenDecoded = await decodeJWT(decodedJWT.SESSION);
           //  console.log(sessionTokenDecoded, "sessionTokenDecoded");
            ucc = sessionTokenDecoded.ucc;
           if(uccArr.includes(ucc)){
                disableBODTimeFlag = false;
            }else{
                disableBODTimeFlag = true;
            }
        }
        else ucc = SLT;
        
        // added by Bhagwat to the Integrate BOD Downtime page
        const currentDateTime=new Date();
        const startTime = new Date(currentDateTime.toLocaleString('en-US',  { timeZone: 'Asia/Kolkata' }));
        const [startHours, startMinutes, startSeconds] = bodStartTime.split(':').map(Number);
        startTime.setHours(startHours, startMinutes, startSeconds, 0); //BOD Start Time

        const endTime = new Date(currentDateTime.toLocaleString('en-US',  { timeZone: 'Asia/Kolkata' }));
        const [endHours, endMinutes, endSeconds] = bodTime.split(':').map(Number);
        endTime.setHours(endHours, endMinutes, endSeconds, 0)  //BOD Time
        const currentUserDateTime=new Date(currentDateTime.toLocaleString('en-US',  { timeZone: 'Asia/Kolkata' }))
        
        if(disableBODTimeFlag){
            if((currentUserDateTime.getTime()>= startTime.getTime() && currentUserDateTime <= endTime.getTime())){
                let errmsg = "Strategybot Request: BOD Timeout ucc:"+ucc;
                errLog(errmsg);
                return res.render('error/bod-downTime-page', { 
                    status: 401,
                    message: 'BOD Timeout',
                    data: {
                        theme,
                        mode
                    } 
                });
            } 
        }   
        //end
        if(env == 'dev') console.log('UCC: ',ucc);

        let position = 'NIFTY';
        let positionToken = -999;
        exchange = 'NSEFO';
        let tokensCM = [];
        let tokensFO = [];
        // let tokensBSE = [];
        let tokensCD = [];
        let tokensBSEFO = [];
        let tokensBSECM = [];
        let tokensMCX = [];

        // Get trades
        let trades = {};

        if(urlSymbol && urlExchg){
            Object.keys(cmSymbols).forEach(key => {
                const currentExchange = cmSymbols[key].Exchange;
                if((cmSymbols[key].fullName.toUpperCase() == urlSymbol.toUpperCase()) && currentExchange.includes(urlExchg)) {
                    if(isBseEnable == 'false' && (key.split('_')[0] === 'BSE')) return;
                    if(isMcxEnable == 'false' && (key.split('_')[0] === 'MCX')) return;
                    position = key.split('_')[1];
                    positionToken = cmSymbols[key].token
                    exchange = currentExchange;
                    urlSymbolFlag = true
                }
            });
        }
        else if(BT_path){
            isBacktestPathFlag = true;
        }
        else if (basketID) {
                // async function fetchBasketDetails(basketID, authToken) {
                //     try {
                //         const url = `${getbasketapi}/?Basket=${basketID}`;
                //         const headers = {'Authorization-Token': authToken};
                //         const response = await fetch(url, { method: 'GET', headers });
                //         if (!response.ok) {
                //             throw new Error(`Error: ${response.status} ${response.statusText}`);
                //         }
                //         const basketResponse = await response.json();
                //         return basketResponse;
                //     } catch (error) {
                //         console.error('Failed to fetch basket details:', error.message);
                //         return null
                //     }
                // }

                // basketValues  = await fetchBasketDetails(basketID, token)
                // basketValues = {
                //     "Name": "Custom NIFTY",
                //     "Exchange": "NSEFO",
                //     "Symbol": "NIFTY",
                //     "Journey": "",
                //     "LegInfo": [
                //         {
                //             "Token": 51118,
                //             "Lots": 1,
                //             "Direction": "BUY",
                //             "Expiry": "27MAR25"
                //         },
                //         {
                //             "Token": 51120,
                //             "Lots": 1,
                //             "Direction": "BUY",
                //             "Expiry": "27MAR25"
                //         }
                //     ]
                // }
                errLog(path+'|BASKET RESPONSE|'+`${ucc}|${device}|${JSON.stringify(basketValues)}`);
                 
                 
                if (basketValues) {
                    let basketValues_exchange = basketValues.Exchange;
                    let basketValues_symbol = basketValues.Symbol;
                    let tokenArray = (basketValues.Journey!='BACKTEST') ? basketValues.LegInfo.map(leg => leg.Token) : [];
                    let stockobjexchange = (basketValues_exchange === 'BSEFO') ? 'BFO_' : (basketValues_exchange === 'NSEFO') ? 'NFO_' : basketValues.Exchange+"_";

                    //checking if the tokens exits or not 
                    if(basketValues.Journey!='BACKTEST'){
                        tokenArray.forEach(basketToken => {
                            if (!stockObj[`${stockobjexchange}` + basketToken] || stockObj[`${stockobjexchange}` + basketToken].name != basketValues_symbol) {
                                basketsessiontimeout = true;
                                let errmsg = `Strategybot/basket Token not found: ${basketToken}|UCC: ${ucc}`;
                                errLog(errmsg);
                            }
                        });
                    };

                    

                    //option chain and symbol change code
                    if (isBseEnable == 'false' && basketValues_exchange == 'BSEFO') basketsessiontimeout = true;
                    if (isMcxEnable == 'false' && basketValues_exchange == 'MCX') basketsessiontimeout = true;
                    let basketCmKey = basketValues_exchange.substring(0,3) + '_' + basketValues_symbol;
                    if(cmSymbols[basketCmKey]){
                        position = basketValues_symbol
                        positionToken = cmSymbols[basketCmKey].token
                        exchange = basketValues_exchange;
                        basketIDFlag = true;
                    }
                }
                else{basketsessiontimeout = true;}

                if (basketsessiontimeout) {
                    infoLog(path, journey, `${ucc}|${device}|unavailable`);
                    if(mode=='web'){
                        return res.render('error/session-timeout-web', { 
                            status: 401,
                            message: validationRes.Message, 
                            data: {
                                theme
                            } 
                        });
                    }
                        else{
                        return res.render('error/session-timeout', { 
                            status: 401,
                            message: validationRes.Message, 
                            data: {
                                theme
                            } 
                        });
                    }
                }
                 
            }


        if(urlSymbol) infoLog(path, journey, `${ucc}|${device}|${urlSymbol.toLowerCase()}`);
        else if(basketIDFlag) infoLog(path, journey, `${ucc}|${device}|${position}`);
        else if(isBacktestPathFlag) infoLog(path, BT_path.toUpperCase(), `${ucc}|${device}`);

        else infoLog(path, journey, `${ucc}|${device}`);
        // const end = Date.now();
        // console.log(`[ROOT_ROUTE ${getLogTime()}] Route time: ${(end - start)/1000}s`) 

        // csrf token generation
        // if (req.session.csrf === undefined) {
        //     req.session.csrf = randomBytes(100).toString('base64');
        // }
        // if(env != 'prod') console.log(req.session);

        const sbOpenMaxLimit = process.env.SB_OPEN_MAXLIMIT;
        const sbSavedMaxLimit = process.env.SB_SAVED_MAXLIMIT;
        const freezeLimitMultiplier = process.env.FREEZE_LIMIT_MULTIPLIER;
        const sbFAQ = process.env.SB_FAQ;
        const sbHTU = process.env.SB_HTU;
        const isBacktestEnable = process.env.ISBACKTEST_ENABLE;
        const isMixPanelEventEnable = process.env.ISMIXPANEL_EVENTS_ENABLE;
        const strategySocketInterval = process.env.STRAT_SOCKET_RECONNECTION_INTERVAL || 3000;

        const payoffPriceAPI = oneTouchBaseURL + process.env.API_PAYOFF_PRICE;
        const payoffTimeAPI = oneTouchBaseURL + process.env.API_PAYOFF_TIME;
        const payoffIVAPI = oneTouchBaseURL + process.env.API_PAYOFF_IV;
        const marginCalAPI = oneTouchBaseURL + process.env.API_MARGIN_CAL;
        const availableFunds = oneTouchBaseURL + process.env.API_FETCH_AVAILABLE_MARGIN;
        const fetchOrdersAPI = oneTouchBaseURL + process.env.API_FETCH_ORDERS;
        const fetchOrderHistory = oneTouchBaseURL + process.env.API_FETCH_ORDER_HISTORY;
        const segmentCheckAPI = oneTouchBaseURL + process.env.API_FETCH_SEGMENT_CHECK;
        const brokerageAPI = oneTouchBaseURL + process.env.API_BROKERAGE;
        const rdmStratAPI = oneTouchBaseURL + process.env.API_GET_RDM_STRATEGIES
        const chartGetSpecificAPI = oneTouchBaseURL + process.env.API_CHART_GETSPECIFIC;
        const chartGetIntradayAPI = oneTouchBaseURL + process.env.API_CHART_GETINTRADAY;
        const chartOIAPI = oneTouchBaseURL + process.env.API_CHART_OI;

        //backtesting strat--Add commentMore actions
        let BT_fetchAllStrat =   oneTouchBacktestingURL +process.env.API_FETCH_ALLBACKTESTSTRAT;
        let BT_allstrathistory =   oneTouchBacktestingURL +process.env.API_ALL_BACKTEST_TRADES;
        let BT_graphNSummry =   oneTouchBacktestingURL +process.env.API_BACKTEST_GRAPH_AND_SUMMRY;
        let BT_runStrat =   oneTouchBacktestingURL +process.env.API_BACKTEST_START;
        let BT_saveStrat  =   oneTouchBacktestingURL +process.env.API_SAVE_BACKTESTSTRAT;
        let BT_deleteStrat =   oneTouchBacktestingURL +process.env.API_DELETE_BACKTESTSTRAT;
        let BT_specificStratDetail =  oneTouchBacktestingURL +process.env.API_FETCH_SPECIFIC_BACKTEST;
        let BT_renameBacktest =  oneTouchBacktestingURL +process.env.API_RENAME_BACKTEST;

        let BTleg_length = process.env.LEG_LENGTH;
        let BTperdayLimit = process.env.MAX_PERDAY;
        let BTpercustomerLimit = process.env.MAX_PERCUSTOMER;
        let BTKnowMoreURL_leg = process.env.KNOW_MORE_BUTTON_URL_LEG;
        let BTKnowMoreURL_overSettings = process.env.KNOW_MORE_BUTTON_URL_OVRALLSETTING;
        let BTHowtoUseLink = process.env.HOW_TO_USE_LINK;
        let BTFaqLink = process.env.FAQ_BTLINK
        let BT_startDate = process.env.BACKTESTING_START_DATE;
        let BT_startDate_finMid = process.env.BACKTESTING_START_DATE_FINMID;
        let BT_allowed_symbolds = process.env.ALLOWED_SYMBOLS_BACKTESTING.split(',');
        let BT_addon_featureEnabled = process.env.IS_ADDON_FEATURE_ENABLE;

        const indexPricePercent = process.env.INDEX_PRICE_PERCENT;
        const stockPricePercent = process.env.STOCK_PRICE_PERCENT;

        let datacenter = 'na';
        if(oneTouchBaseURL.includes('monetouch')) datacenter = 'gdc';
        // if(oneTouchBacktestingURL.includes('monetouch')) datacenter = 'gdc';
        else if(oneTouchBaseURL.includes('conetouch')) datacenter = 'adc';

        res.render('index', { 
            status: 200,
            message: 'Success',
            initialParams: {
                cacheVersion,
                theme,
                state,
                mode,
                device,
                path,
                CDN: process.env.CDN,
                env,
                queryCookieEnabled,
                isBacktestEnable,
                prod_env,
                mixpanelToken,
                newMarginOldFormula,
                marketCloseFO12hr,
                marketStartFO,
                marketCloseFO,
                mcxAutoSquareoffTime,
                cache:{
                    legsAddedLimit,
                    basketIDFlag,
                    basketValues,
                },
                backtestapi:{
                    BT_addon_featureEnabled,
                    BTHowtoUseLink,
                }
            },
            data: encryptPayload({
            // data:{
                // credentials: { 
                //     SLT,
                //     token
                // }, 
                api: {
                    socketAPI,
                    fastSocketAPI,
                    strategySocketAPI,
                    validationAPI,
                    payoffPriceAPI, 
                    payoffTimeAPI, 
                    payoffIVAPI,
                    marginCalAPI,
                    availableFunds,
                    fetchOrdersAPI,
                    fetchOrderHistory,
                    errLogFolder,
                    marketStartFO,
                    marketCloseFO,
                    marketStartMCX,
                    marketCloseMCX,
                    mcxAutoSquareoffTime,
                    mcxSessionBreaker,
                    bodFO,
                    segmentCheckAPI,
                    rdmStratAPI,
                    brokerageAPI,
                    chartGetSpecificAPI,
                    chartGetIntradayAPI,
                    chartOIAPI
                },
                backtestapi:{
                 BT_allstrathistory,
                 BT_fetchAllStrat,
                 BT_graphNSummry,
                 BT_runStrat,
                 BT_saveStrat,
                 BT_deleteStrat,
                 BT_specificStratDetail,
                 BT_renameBacktest,
                 brokerageAPI,
                 BTleg_length,
                 BTperdayLimit,
                 BTpercustomerLimit,
                 BTKnowMoreURL_leg,
                 BTKnowMoreURL_overSettings,
                 BTHowtoUseLink,
                 BTFaqLink,
                 BT_startDate,
                 BT_startDate_finMid,
                 BT_allowed_symbolds,
                 BT_addon_featureEnabled

                },

                cache: {
                    position,
                    exchange,
                    positionToken,
                    tokensCM,
                    tokensFO,
                    tokensCD,
                    tokensBSEFO,
                    tokensBSECM,
                    tokensMCX,
                    trades,
                    cacheVersion,
                    freezeLimitObj,
                    fundsCMexchgToken,
                    wlUsrchk,
                    ucc,
                    datacenter,
                    sbOpenMaxLimit,
                    sbSavedMaxLimit,
                    sbFAQ,
                    sbHTU,
                    isBseEnable,
                    isMcxEnable,
                    MCX_SOCKET_SOURCE,
                    urlSymbolFlag,
                    basketIDFlag,
                    basketValues,
                    legsAddedLimit,
                    freezeLimitMultiplier,
                    urlSymbol,
                    journey,
                    indexPricePercent,
                    stockPricePercent,
                    isWeekendOff,
                    disabledWeekendDays
                },
                theme,
                state,
                mode,
                device,
                path,
                env,
                CDN: process.env.CDN,
                bodTime,
                prod_env,
                isBacktestEnable,
                isMixPanelEventEnable,
                BT_path,
                newMarginOldFormula,
                NEO_SEARCH_URL: process.env.NEO_SEARCH_URL,
                NEO_BASE_URL: process.env.NEO_BASE_URL,
                IFRAME_BASE_URL: process.env.IFRAME_BASE_URL,
                strategySocketInterval
            // },
            }),
            // shifted credentials from data to prevent render inside inspect element 7/12/2022 parth
            // credentials: {
            credentials: encryptPayload({
                SLT,
                token,
                decodedJWT,
            // },
            }),
            encryptionKey: process.env.ENCRYPTION_SECRET_KEY
        });
        errLog('SLT page loaded: '+SLT);
        } catch (error) {
            errLog('Error occured in strategybot validateSuccess: '+error);
        }
        }

    } catch (err) {
        // if(env != 'prod') console.log(`[Exception : ${getLogTime()}] ${err.message}`);
        // return res.render('index', { 
        //     status: 500,
        //     message: 'Something went wrong',
        //     data: {
        //         theme
        //     } 
        // });
        
        // errLog("Exception : "+ err.toString());

        let errmsg = `Strategybot Request: ${req.originalUrl} [SERVER_CRASH] ${err.message}`;
        // if(env != 'prod') console.log(errmsg);
        errLog(errmsg);
        try {
            if(mode=='web')
            return res.render('error/session-timeout-web', { 
                status: 401,
                message: '',
                data: {
                    theme
                } 
            });
            else
            return res.render('error/session-timeout', { 
                status: 401,
                message: '',
                data: {
                    theme
                } 
            });
        } catch (error) {
            errLog(error.message);
        }
       
    }
}

// exports.decodeJWT = async (req, res) => {
//     try {
//         let jwtToken = req.params.jwttoken;
//         //Testing JWT decode Library: 
//         var decoded = jwt_decode(jwtToken);

//         res.status(200).json({
//             data: decoded,
//         })
//     } catch (error) {
//         errLog('Error occured in exports.decodeJWT: '+ error);
//     }
// }


exports.decodeNewJWT = async (req, res) =>{

    try {
        let jwtToken = req.params.jwtToken;

        var decoded = jwt_decode(jwtToken);

        res.status(200).json({
         data: decoded,
         })
        
    } catch (error) {
        errLog('Error occured in exports.decodeNewJWT: '+ error);
    }
}





async function decodeJWT(jwtToken) {
    try {
        //Testing JWT decode Library: 
        var decoded = jwt_decode(jwtToken);
        return decoded;
    } catch (error) {
        errLog('Error occured in exports.decodeJWT: '+ error);
    }
}

async function makeAlertGetAllReq(api, header){
    try {
        let data = await makeRequest(api, {header});
        return data;
    } catch (e) {
       errLog("Error occured in makeAlertGetAllReq(SC) : " + e);
    }
}

exports.allTrades = (req, res) => {
    try {
        res.set('Cache-Control', 'public, max-age=86400');
        incrementApiErrors(allTradesApi, 'GET_200')
        res.status(200).json({
            // data: allTrades,
            data: compactAllTradesWithSchema,
        })
    } catch (e) {
        errLog("Error occured in exports.allTrades : " + e);
    }
}

exports.serveCashSymbolsForLiteSearch = (req, res) => {
    try {
        res.set('Cache-Control', 'public, max-age=86400');
        res.status(200).json({ data: symbolFullNameMap });
    } catch (e) {
        errLog("Error occured in exports.serveCashSymbolsForLiteSearch : " + e);
    }
};

exports.cmSymbols = (req, res) => {
    try {
        res.set('Cache-Control', 'public, max-age=86400');
        let cmSymbolsResult={};
        for(key in cmSymbols){
            const symbol = key?.split('_')[1];
            const exchange = cmSymbols[key].Exchange;
            if(stockExpiryMap.has(exchange+'_'+symbol)){
                cmSymbolsResult[key] = cmSymbols[key];
            }
        }
        incrementApiErrors('/api/cmSymbols/', 'GET_200')
        res.status(200).json({
            data: cmSymbolsResult,
        })
    } catch (e) {
        errLog("Error occured in exports.cmSymbols : " + e);
    }
}

exports.getDayOffs = (req, res) => {
    try {
        res.set('Cache-Control', 'public, max-age=86400');
        incrementApiErrors('/api/getdayoffs/', 'GET_200')
        res.status(200).json({
            data: dayOffsArr,
        })
    } catch (e) {
        errLog("Error occured in exports.getDayOffs : " + e);
    }
}

exports.getGifs = (req, res) => {
    try {
        res.set('Cache-Control', 'public, max-age=86400');
        if (req.params.gifnum == 3) {
            res.status(200).json({
                data: globalGifArray.exit,
            })
        }
        else if (req.params.gifnum == 2) {
            res.status(200).json({
                data: globalGifArray.price,
            })
        }
        else if (req.params.gifnum == 1) {
            res.status(200).json({
                data: globalGifArray.straddle,
            })
        }
        
    } catch (e) {
        errLog("Error occured in exports.getGifs : " + e);
    }
}

// if(env != 'prod') console.log(stockMap);
exports.getStockMap = (req, res) => {
    try {
        let token = req.params.token;
        let reqRow = stockMap.get(token);
        incrementApiErrors('/api/getStockMap/', 'GET_200')
        res.status(200).json({
            data: reqRow,
        })
    } catch (e) {
        errLog("Error occured in exports.getStockMap : "+ e);
    }
}

// old logic
// exports.getAllExpiry = (req, res) => {
//     try {
//         let startTimer = Date.now();
//         let weeklyExpiry = [];
//         let monthlyExpiry = [];
//         let allExpiry = [];

//         const symbol = req.params.symbol;
//         // Get all dates in format '04APR22'
//         const arr = [...stockArr];
//         const dates = new Set(); 
//         const currentMonth = new Intl.DateTimeFormat('en-US', { 
//             month: 'short' 
//         }).format(new Date());
//         let currentYear= new Date();
//         currentYear= +currentYear.getFullYear().toString().substring(2)
//         const nextYear=currentYear+1;
//         let nextMonth;
//         let now = new Date();
//         if (now.getMonth() == 11) {
//             const curr = new Date(now.getFullYear() + 1, 0, 1);
//             nextMonth = new Intl.DateTimeFormat('en-US', { 
//                 month: 'short' 
//             }).format(curr);
//         } else {
//             const curr = new Date(now.getFullYear(), now.getMonth() + 1, 1);
//             nextMonth = new Intl.DateTimeFormat('en-US', { 
//                 month: 'short' 
//             }).format(curr);
//         }
//         let count=0;
//         arr.forEach((row) => {
//             const tempRow = row.split('|');
//             if (
//                 tempRow[1] === symbol.toUpperCase() &&
//                 (tempRow[4].toLowerCase().includes(currentMonth.toLowerCase()) ||
//                 tempRow[4].toLowerCase().includes(nextMonth.toLowerCase())) &&
//                 (tempRow[4].toLowerCase().includes(currentYear) || tempRow[4].toLowerCase().includes(nextYear) ) &&
//                 tempRow[14].replace(/(\r\n|\n|\r)/gm, '') != 'XX'
//             ) {
//                 dates.add(tempRow[4]);
//             } 
//         });

//         // Convert all dates from '04APR22' to '2022-04-22' format
//         dates.forEach(date => {
//             let d = new Date(`${date} 24:00:00`).toISOString();
//             d = d.split('T')[0];
//             allExpiry.push(d);

//             weeklyExpiry.push(d.split('-')[2]);
//         });

//         // Get all monthly expiry
//         allExpiry.forEach((date, index) => {
//             let month = date.split('-')[1];
//             let d = date.split('-')[2];

//             if (month != allExpiry[index + 1]?.split('-')[1]) {
//                 monthlyExpiry.push(d);
//             }
//         })

//         monthlyExpiry = [...new Set(monthlyExpiry)];

//         let endTimer = Date.now();
//         if(env != 'prod') console.log(`[EXPIRY_API_TIMER ${getLogTime()}] Total time: ${(endTimer - startTimer)/1000}s`) 

//         res.status(200).json({
//             data: {
//                 weeklyExpiry,
//                 monthlyExpiry,
//                 allExpiry
//             },
//         });
//     } catch (e) {
//         errLog("Error occured in exports.getAllExpiry : "+ e);
//     }
    
// };


exports.getAllExpiry = (req, res) => {
    try {
        res.set('Cache-Control', 'public, max-age=86400');
        let startTimer = Date.now();
        let weeklyExpiry = [];
        let monthlyExpiry = [];
        let allExpiry = [];

        const symbol = req.params.symbol;
        const exchange = req.params.exchange;
        // Get all dates in format '04APR22'
        // const arr = [...stockArr];
        const obj = {...stockObj};

        const currentMonth = new Intl.DateTimeFormat('en-US', { 
            month: 'short' 
        }).format(new Date());
        let currentYear= new Date();
        currentYear= +currentYear.getFullYear().toString().substring(2)
        const nextYear=currentYear+1;
        let nextMonth;
        let nextMonth2;
        let now = new Date();
        if (now.getMonth() == 11) {
            const curr = new Date(now.getFullYear() + 1, 0, 1);
            const next = new Date(curr.getFullYear(), curr.getMonth() + 1, 1);
            nextMonth = new Intl.DateTimeFormat('en-US', { 
                month: 'short' 
            }).format(curr);

            nextMonth2 = new Intl.DateTimeFormat('en-US', { 
                month: 'short' 
            }).format(next);

        } else {
            const curr = new Date(now.getFullYear(), now.getMonth() + 1, 1);
            nextMonth = new Intl.DateTimeFormat('en-US', { 
                month: 'short' 
            }).format(curr);

            if(curr.getMonth() == 11){
                const next = new Date(curr.getFullYear() + 1, 0, 1);
                nextMonth2 = new Intl.DateTimeFormat('en-US', { 
                    month: 'short' 
                }).format(next);
            }
            else {
                const next = new Date(curr.getFullYear(), curr.getMonth() + 1, 1);
                nextMonth2 = new Intl.DateTimeFormat('en-US', { 
                    month: 'short' 
                }).format(next);
            }
        }

        // commented these extra loops because it's already done while reading contract files
        // Object.keys(obj).forEach((key) => {
        //     // const tempRow = row.split(',');
        //     const tempObj = obj[key];
        //     if(
        //         tempObj.name === symbol.toUpperCase() &&
        //         (tempObj.expiry.toLowerCase().includes(currentMonth.toLowerCase()) ||
        //         tempObj.expiry.toLowerCase().includes(nextMonth.toLowerCase()) || 
        //         tempObj.expiry.toLowerCase().includes(nextMonth2.toLowerCase())) &&
        //         (tempObj.expiry.toLowerCase().includes(currentYear) || tempObj.expiry.toLowerCase().includes(nextYear) ) &&
        //         tempObj.option.replace(/(\r\n|\n|\r)/gm, '') == 'XX' &&
        //         exchange == 'NSECD'
        //     )
        //     {
        //         let tempMon = new Date(tempObj.expiry).getMonth() + 1;
        //         let tempYear = new Date(tempObj.expiry).getFullYear();
        //         let lastMonthDate = new Date(tempYear, tempMon, 0).getDate();
        //         let expDate = new Date(tempObj.expiry).getDate();

        //         let difference = Math.abs(lastMonthDate - expDate);
        //         if(difference <= 6){
        //             let year = new Date(tempObj.expiry).getFullYear();
        //             let month = getCustomDate(tempObj.expiry).month;
        //             let Expiry = tempObj.expiry;

        //             let futMapKey = symbol+'_NSECD'+'_'+month+year;
        //             if(futCDExpDictionary1.has(futMapKey)){
        //                 let savedExpArr = futCDExpDictionary1.get(futMapKey);
        //                 savedExpArr.push(Expiry);
        //                 futCDExpDictionary1.set(futMapKey, savedExpArr);
        //             }
        //             else{
        //                 futCDExpDictionary1.set(futMapKey, [Expiry]);
        //             }
        //         }
        //     }
        // });

        // //Sorting each List of futCDExpDictionary1 Expiry Date by descending order
        // futCDExpDictionary1.forEach(expArr => {
        //     expArr.sort((expA, expB)=>new Date(expB) - new Date(expA));
        //     // if(env != 'prod') console.log(expArr);
        // });

        // Object.keys(obj).forEach((key) => {
        //     // const tempRow = row.split(',');
        //     const tempObj = obj[key];
        //     if(
        //         tempObj.name === symbol.toUpperCase() &&
        //         (tempObj.expiry.toLowerCase().includes(currentMonth.toLowerCase()) ||
        //         tempObj.expiry.toLowerCase().includes(nextMonth.toLowerCase()) || 
        //         tempObj.expiry.toLowerCase().includes(nextMonth2.toLowerCase())) &&
        //         (tempObj.expiry.toLowerCase().includes(currentYear) || tempObj.expiry.toLowerCase().includes(nextYear) ) &&
        //         tempObj.option.replace(/(\r\n|\n|\r)/gm, '') == 'XX' &&
        //         exchange == 'NSECD'
        //     )
        //     {
        //         let year = new Date(tempObj.expiry).getFullYear();
        //         let month = getCustomDate(tempObj.expiry).month;
        //         let currentExpiry = getCustomDate(tempObj.expiry).fullDate;

        //         let futMapKey = symbol+'_NSECD'+'_'+month+year;
        //         if(futCDExpDictionary2.has(futMapKey)){
        //             let savedExpiryArr = futCDExpDictionary1.get(futMapKey);
        //             savedExpiryArr.forEach(exp => {
        //                 futCDExpDictionary2.set(futMapKey, getCustomDate(exp).fullDate);
        //             });
        //         }
        //         else{
        //             futCDExpDictionary2.set(futMapKey, currentExpiry);
        //         }
        //     }

        //     if(
        //         tempObj.name === symbol.toUpperCase() &&
        //         (tempObj.expiry.toLowerCase().includes(currentMonth.toLowerCase()) ||
        //         tempObj.expiry.toLowerCase().includes(nextMonth.toLowerCase()) || 
        //         tempObj.expiry.toLowerCase().includes(nextMonth2.toLowerCase())) &&
        //         (tempObj.expiry.toLowerCase().includes(currentYear) || tempObj.expiry.toLowerCase().includes(nextYear) ) &&
        //         tempObj.option.replace(/(\r\n|\n|\r)/gm, '') == 'XX' &&
        //         exchange == 'NSEFO'
        //     )
        //     {
        //         let year = new Date(tempObj.expiry).getFullYear();
        //         let month = getCustomDate(tempObj.expiry).month;
        //         let currentExpiry = getCustomDate(tempObj.expiry).fullDate;

        //         let futMapKey = symbol+'_NSEFO'+'_'+month+year;
        //         if(futFOExpDictionary.has(futMapKey)){
        //             let savedExpiry = futFOExpDictionary.get(futMapKey);
        //             if(currentExpiry > savedExpiry){
        //                 futFOExpDictionary.set(futMapKey, currentExpiry);
        //             }
        //         }
        //         else{
        //             futFOExpDictionary.set(futMapKey, currentExpiry);
        //         }
        //     }

        //     if(
        //         tempObj.name === symbol.toUpperCase() &&
        //         (tempObj.expiry.toLowerCase().includes(currentMonth.toLowerCase()) ||
        //         tempObj.expiry.toLowerCase().includes(nextMonth.toLowerCase()) || 
        //         tempObj.expiry.toLowerCase().includes(nextMonth2.toLowerCase())) &&
        //         (tempObj.expiry.toLowerCase().includes(currentYear) || tempObj.expiry.toLowerCase().includes(nextYear) ) &&
        //         tempObj.option.replace(/(\r\n|\n|\r)/gm, '') == 'XX' &&
        //         exchange == 'MCX'
        //     )
        //     {
        //         let year = new Date(tempObj.expiry).getFullYear();
        //         let month = getCustomDate(tempObj.expiry).month;
        //         let currentExpiry = getCustomDate(tempObj.expiry).fullDate;

        //         let futMapKey = symbol+'_MCX'+'_'+month+year;
        //         if(futMCXExpDictionary.has(futMapKey)){
        //             let savedExpiry = futMCXExpDictionary.get(futMapKey);
        //             if(currentExpiry > savedExpiry){
        //                 futMCXExpDictionary.set(futMapKey, currentExpiry);
        //             }
        //         }
        //         else{
        //             futMCXExpDictionary.set(futMapKey, currentExpiry);
        //         }
        //     }
        // });

        Object.keys(obj).forEach((key) => {
            // const tempRow = row.split(',');
            const tempObj = obj[key];
            if(
                tempObj.name === symbol.toUpperCase() &&
                (tempObj.expiry.toLowerCase().includes(currentMonth.toLowerCase()) ||
                tempObj.expiry.toLowerCase().includes(nextMonth.toLowerCase()) || 
                tempObj.expiry.toLowerCase().includes(nextMonth2.toLowerCase())) &&
                (tempObj.expiry.toLowerCase().includes(currentYear) || tempObj.expiry.toLowerCase().includes(nextYear) ) &&
                tempObj.option.replace(/(\r\n|\n|\r)/gm, '') == 'XX' &&
                exchange == 'NSECD'
            )
            {
                let expiry = getCustomDate(tempObj.expiry).fullDate;
                let month = getCustomDate(tempObj.expiry).month;
                //to set weekly and monthly expiry tag
                let year = new Date(tempObj.expiry).getFullYear();
                let futMapKey = tempObj.name+'_NSECD'+'_'+month+year;
                
                let d = expiry.split('-')[0];

                if(futCDExpDictionary2.has(futMapKey)) {
                    let savedExpiry = futCDExpDictionary2.get(futMapKey);
                    if(savedExpiry == expiry) {
                        // expiryTag = 'M';
                        
                        monthlyExpiry.push(d);
                    }
                    else {
                        // expiryTag = 'W'
                        weeklyExpiry.push(d);
                    };
                }
                else {
                    // expiryTag = 'L';
                    monthlyExpiry.push(d);
                }
            }

            // added !tempObj.option and exchange == 'BSEFO' for bse expiry logic
            // where !tempObj.option means it could be BSE fut
            if(
                tempObj.name === symbol.toUpperCase() &&
                (tempObj.expiry.toLowerCase().includes(currentMonth.toLowerCase()) ||
                tempObj.expiry.toLowerCase().includes(nextMonth.toLowerCase()) || 
                tempObj.expiry.toLowerCase().includes(nextMonth2.toLowerCase())) &&
                (tempObj.expiry.toLowerCase().includes(currentYear) || tempObj.expiry.toLowerCase().includes(nextYear) ) &&
                (tempObj.option.replace(/(\r\n|\n|\r)/gm, '') == 'XX' || !tempObj.option) &&
                (exchange == 'NSEFO' || exchange == 'BSEFO')
            )
            {
                let expiry = getCustomDate(tempObj.expiry).fullDate;
                let month = getCustomDate(tempObj.expiry).month;
                //to set weekly and monthly expiry tag
                let year = new Date(tempObj.expiry).getFullYear();
                let futMapKey = tempObj.name+'_'+exchange+'_'+month+year;

                let d = expiry.split('-')[0];

                if(futFOExpDictionary.has(futMapKey)) {
                    let savedExpiry = futFOExpDictionary.get(futMapKey);
                    if(savedExpiry == expiry) {
                        // expiryTag = 'M';
                        monthlyExpiry.push(d);
                    }
                    else {
                        // expiryTag = 'W'
                        weeklyExpiry.push(d);
                    };
                }
                else {
                    // expiryTag = 'L';
                    monthlyExpiry.push(d);
                }
            }
            
            if(
                tempObj.name === symbol.toUpperCase() &&
                (tempObj.expiry.toLowerCase().includes(currentMonth.toLowerCase()) ||
                tempObj.expiry.toLowerCase().includes(nextMonth.toLowerCase()) || 
                tempObj.expiry.toLowerCase().includes(nextMonth2.toLowerCase())) &&
                (tempObj.expiry.toLowerCase().includes(currentYear) || tempObj.expiry.toLowerCase().includes(nextYear) ) &&
                tempObj.option.replace(/(\r\n|\n|\r)/gm, '') == 'XX' &&
                exchange == 'MCX'
            )
            {
                let expiry = getCustomDate(tempObj.expiry).fullDate;
                let month = getCustomDate(tempObj.expiry).month;
                //to set weekly and monthly expiry tag
                let year = new Date(tempObj.expiry).getFullYear();
                let futMapKey = tempObj.name+'_MCX'+'_'+month+year;

                let d = expiry.split('-')[0];

                if(futMCXExpDictionary.has(futMapKey)) {
                    let savedExpiry = futMCXExpDictionary.get(futMapKey);
                    if(savedExpiry == expiry) {
                        // expiryTag = 'M';
                        monthlyExpiry.push(d);
                    }
                    else {
                        // expiryTag = 'W'
                        weeklyExpiry.push(d);
                    };
                }
                else {
                    // expiryTag = 'L';
                    monthlyExpiry.push(d);
                }
            }

            if(tempObj.name === symbol.toUpperCase() &&
            (tempObj.expiry.toLowerCase().includes(currentMonth.toLowerCase()) ||
            tempObj.expiry.toLowerCase().includes(nextMonth.toLowerCase()) || 
            tempObj.expiry.toLowerCase().includes(nextMonth2.toLowerCase())) &&
            (tempObj.expiry.toLowerCase().includes(currentYear) || tempObj.expiry.toLowerCase().includes(nextYear)) 
            // && tempObj.option.replace(/(\r\n|\n|\r)/gm, '') == 'XX'
            )
            {
                let d = new Date(`${tempObj.expiry} 24:00:00`).toISOString();
                d = d.split('T')[0];
                if(allExpiry.indexOf(d) == -1) allExpiry.push(d);
                if(weeklyExpiry.indexOf(d.split('-')[2]) == -1) weeklyExpiry.push(d.split('-')[2]);
            }
        });

        let endTimer = Date.now();
        if(env != 'prod') console.log(`[EXPIRY_API_TIMER ${getLogTime()}] Total time: ${(endTimer - startTimer)/1000}s`) 

        if(!weeklyExpiry || !monthlyExpiry || !allExpiry){
            errLog('getAllExpiry : symbol: '+symbol + ', exchange: '+exchange+', Object.keys(obj).length: '+Object.keys(obj).length);
            errLog('weeklyExpiry: '+weeklyExpiry);
            errLog('monthlyExpiry: '+monthlyExpiry);
            errLog('allExpiry: '+allExpiry);
        }
        incrementApiErrors('/api/expiry/', 'GET_200')
        res.status(200).json({
            data: {
                weeklyExpiry,
                monthlyExpiry,
                allExpiry
            },
        });
    } catch (e) {
        errLog("Error occured in exports.getAllExpiry : "+ e);
    }
    
};

exports.getOCstockSymbols = (req, res) => {
    try {
        res.set('Cache-Control', 'public, max-age=86400');
        incrementApiErrors('/api/ocStockSymbols/', 'GET_200')
        res.status(200).json({
            data: ocStockSymbolsObj,
        })
    } catch (e) {
        errLog("Error occured in exports.getOCstockSymbols : "+ e);
    }
}

exports.getAllStrikes = (req,res) => {
    try {
        res.set('Cache-Control', 'public, max-age=86400');
        incrementApiErrors('/api/allStrikes/', 'GET_200')
        const symbol = req.params.symbol.toUpperCase();
        const exchange = req.params.exchange.toUpperCase();
        const expiry = req.params.expiry.toUpperCase();

        const strikeArr = []
        const symbolArr = stockSymbolsMap.get(exchange+"_"+symbol);
        if(exchange == 'MCX'){
            symbolArr.forEach((row, index) => {
                // const tempRow = row.split('|');
                const tempRow = row;
        
                if (tempRow[6] === symbol && tempRow[54] === expiry) {
                    const optionType = tempRow[56].replace(/(\r\n|\n|\r)/gm, '')
                    if ( optionType === 'CE' || optionType === 'PE') {
                        strikeArr.push(+tempRow[55])
                    } 
                }
            });
        }
        else{
            // stockArr.forEach((row, index) => {
            symbolArr.forEach((row, index) => {
                // const tempRow = row.split('|');
                const tempRow = row;
        
                if (tempRow[3] === symbol && tempRow[4] === expiry) {
                    const optionType = tempRow[6].replace(/(\r\n|\n|\r)/gm, '')

                    if (optionType === 'CE' || optionType === 'PE') {
                        strikeArr.push(+tempRow[5])
                    }
                }
            });
        }


        res.status(200).json({
            data: strikeArr,
        })
    } catch (error) {
        errLog("Error occured in exports.getAllStrikes : "+ error);
    }
}


exports.getTableData = (req, res) => {
    try {
        res.set('Cache-Control', 'public, max-age=86400');

        let startTimer = Date.now();
        let put;
        let call;
        let lotSize;
        let multiplier;
        let pnlMultiplier;
        let freezeQty;
        let tableData = {};
        const ltp = +(req.params.ltp);
        const aboveAtm = +(req.params.aboveAtm);
        const belowAtm = +(req.params.belowAtm);
        const symbol = req.params.symbol.toUpperCase();
        const expiry = req.params.expiry.toUpperCase();
        const exchange = req.params.exchange.toUpperCase();
        console.log('ltp ', ltp);
        if(isNaN(aboveAtm) && isNaN(belowAtm)){
            console.log('Above ATM All');
            console.log('Below ATM All');
        }
        else{
            console.log('Above ATM ', aboveAtm);
            console.log('Below ATM ', belowAtm);
        }
        console.log('Symbol ', symbol);
        console.log('Expiry ', expiry);
        // 
        const symbolArr = stockSymbolsMap.get(exchange+"_"+symbol);
        
        if(!symbolArr) return
        if(exchange == 'MCX'){
            symbolArr.forEach((row, index) => {
                // const tempRow = row.split('|');
                const tempRow = row;
        
                if (tempRow[6] === symbol && tempRow[54] === expiry) {
                    if (tempRow[56].replace(/(\r\n|\n|\r)/gm, '') === 'CE') {
                        call = {
                            token: tempRow[5],
                            delta: 0,
                            theta: 0,
                            vega: 0,
                            gamma: 0,
                            exchgToken: tempRow[5],
                            freezeQty: tempRow[71] * +tempRow[20] // 71th index is the lots and 20 is the lot size, so multiplying both to get the max trade quantity
                        }
                        put = {};
                        if(tableData[tempRow[55]] == undefined){
                            tableData[tempRow[55]] = {
                                call,
                                put,
                                tickSize :  0.05,   //added by Prajakta on 12072023
                                total: {
                                    delta: 0,
                                    theta: 0,
                                    vega: 0,
                                    gamma: 0
                                },
                            } 
                        }else{
                            tableData[tempRow[55]].call = call
                        }
                    } else if (tempRow[56].replace(/(\r\n|\n|\r)/gm, '') === 'PE') {
                        put = {
                            token: tempRow[5],
                            delta: 0,
                            theta: 0,
                            vega: 0,
                            gamma: 0,
                            exchgToken: tempRow[5],
                            freezeQty: tempRow[71] * +tempRow[20] // 71th index is the lots and 20 is the lot size, so multiplying both to get the max trade quantity
                        }
                        call = {};
                        if(tableData[tempRow[55]] == undefined){
                            tableData[tempRow[55]] = {
                                call,
                                put,
                                tickSize :  0.05,   //added by Prajakta on 12072023
                                total: {
                                    delta: 0,
                                    theta: 0,
                                    vega: 0,
                                    gamma: 0
                                },
                            } 
                        }else{
                            tableData[tempRow[55]].put = put;
                        }
                    }

                    // Get lot size
                    lotSize = +tempRow[20];
                    const mcxMultipliers = getMCXContractMultipliers(tempRow);
                    multiplier = mcxMultipliers.lotMultiplier;
                    pnlMultiplier = mcxMultipliers.pnlMultiplier;
                }
            });
        }
        else{
            // stockArr.forEach((row, index) => {
            symbolArr.forEach((row, index) => {
                // const tempRow = row.split('|');
                const tempRow = row;
        
                if (tempRow[3] === symbol && tempRow[4] === expiry) {
                    if (tempRow[6].replace(/(\r\n|\n|\r)/gm, '') === 'CE') {
                        call = {
                            token: tempRow[0],
                            delta: 0,
                            theta: 0,
                            vega: 0,
                            gamma: 0,
                            exchgToken: tempRow[0],
                            freezeQty: tempRow[40]
                        }
                        put = {};
                        if(tableData[tempRow[5]] == undefined){
                            tableData[tempRow[5]] = {
                                call,
                                put,
                                tickSize :  0.05,   //added by Prajakta on 12072023
                                total: {
                                    delta: 0,
                                    theta: 0,
                                    vega: 0,
                                    gamma: 0
                                },
                            } 
                        }else{
                            tableData[tempRow[5]].call = call
                        }
                    } else if (tempRow[6].replace(/(\r\n|\n|\r)/gm, '') === 'PE') {
                        put = {
                            token: tempRow[0],
                            delta: 0,
                            theta: 0,
                            vega: 0,
                            gamma: 0,
                            exchgToken: tempRow[0],
                            freezeQty: tempRow[40]
                        }
                        call = {};
                        if(tableData[tempRow[5]] == undefined){
                            tableData[tempRow[5]] = {
                                call,
                                put,
                                tickSize :  0.05,   //added by Prajakta on 12072023
                                total: {
                                    delta: 0,
                                    theta: 0,
                                    vega: 0,
                                    gamma: 0
                                },
                            } 
                        }else{
                            tableData[tempRow[5]].put = put;
                        }
                    }
        
                    // if (tempRow[6].replace(/(\r\n|\n|\r)/gm, '') == 'CE' || tempRow[6].replace(/(\r\n|\n|\r)/gm, '') == 'PE') {
                    //     // const nextRow = stockArr[index + 1].split('|');
        
                    //     tableData[tempRow[5]] = {
                    //         call,
                    //         put,
                    //         tickSize: '0.05',//tempRow[6],//added by Prajakta on 12072023
                    //         total: {
                    //             delta: 0,
                    //             theta: 0,
                    //             vega: 0,
                    //             gamma: 0
                    //         },
                    //     }
                    // }
                    // Get lot size
                    lotSize = +tempRow[9];
    
                    // Get multiplier if NSECD
                    multiplier = +tempRow[70];
                }
            });
        }
    
        // Get freezeQty
        freezeQty = exchange == 'MCX' ? symbolArr[0][71] * symbolArr[0][20] : exchange == 'NSECD' ? symbolArr[0][38] : symbolArr[0][40]
        // - Get all strikes keys from tableData
        let keys = Object.keys(tableData);
        keys = keys.map(Number);
        
        if(!keys.length){            
            incrementApiErrors('/api/tabledata/', 'GET_202')
            return res.status(202).json({});
        }
    
        // - Divide arr
        // [low-high, mid-high-low]
        let lower = [];
        let upper = [];
        let lowerStrangle = [];
        let upperStrangle = [];
    
        let close;
        close = keys.reduce((a, b) => {
            return Math.abs(b - ltp) < Math.abs(a - ltp) ? b : a;
        });
    
        // if(env != 'prod') console.log(tableData[close])
        tableData[close].mid = true;
    
        keys.forEach((strike, index) => {
            if (+strike >= close) {
                upper.push(strike); 
            } else {
                lower.push(strike); 
            }
        });
    
        lower.sort(function(a, b){return a - b});
        upper.sort(function(a, b){return a - b});
        // if(env != 'prod') console.log('lower ', lower);
        // if(env != 'prod') console.log('upper ', upper);
    
        lower.reverse();
    
        if(!isNaN(aboveAtm) && !isNaN(belowAtm)){
            lowerStrangle = lower.slice(0, belowAtm);
            upperStrangle = upper.slice(0, belowAtm + 1);
        
            lower = lower.slice(0, aboveAtm);
            upper = upper.slice(0, belowAtm + 1);
        }
        else {
            lowerStrangle = lower
            upperStrangle = upper
        }
    
    
        const filteredTableData = {};
        const filteredTableDataStrangle = {};
    
        lower.forEach(strike => {
            filteredTableData[strike] = tableData[strike];
        });
        upper.forEach(strike => {
            filteredTableData[strike] = tableData[strike];
        });
    
        lowerStrangle.forEach(strike => {
            filteredTableDataStrangle[strike] = tableData[strike];
        });
        upperStrangle.forEach(strike => {
            filteredTableDataStrangle[strike] = tableData[strike];
        });
    
        const subTokens = [];
    
        [...lowerStrangle, ...upperStrangle, ...lower, ...upper].forEach(strike => {
            subTokens.push(tableData[strike].call.token);
            subTokens.push(tableData[strike].put.token);
        });
    
        const uniqueSubToken = [...new Set(subTokens)];
    
        // Get table data diff
        const tableDataDiff = (lower[0] - lower[1]) / 2;
    
        let reverseLower = [...lowerStrangle].reverse();
    
        let endTimer = Date.now();
        if(env != 'prod') console.log(`[TABLE_DATA_API_TIMER ${getLogTime()}] Total time: ${(endTimer - startTimer)/1000}s`) 
        
        incrementApiErrors('/api/tabledata/', 'GET_200')
        res.status(200).json({
            // topStrangle: lowerStrangle,
            // close,
            upper,
            lower,
            mid: close,
            strangleTableArr: [...reverseLower, ...upperStrangle],
            tableDataDiff,
            topStrangle: [upperStrangle[0], ...lowerStrangle],
            bottomStrangle: upperStrangle,
            data: filteredTableData,
            dataStrangle: filteredTableDataStrangle,
            subTokens: uniqueSubToken,
            ltp,
            lotSize,
            multiplier,
            pnlMultiplier,
            freezeQty 
            // //added by sayali causing issue in payoff option chain, i am commenting it now
        }); 
    } catch (e) {
        errLog("Error occured in exports.getTableData : "+ e);
    }
    
}

// 10-11-2022 parth
exports.getFUTTableData = (req, res) => {
    try {
        res.set('Cache-Control', 'public, max-age=86400');
        const symbol = req.params.symbol.toUpperCase();
        const exchange = req.params.exchange.toUpperCase();
        let futSymbolArr = [...futstockSymbolsMap.get(exchange+'_'+symbol)];
        futSymbolArr = futSymbolArr.splice(0,3) // to send only recent 3 months future

        incrementApiErrors('/api/futtabledata/', 'GET_200')
        res.status(200).json({
            data: futSymbolArr,
        })
    } catch (e) {
        errLog("Error occured in exports.getFUTTableData : "+ e);
    }
}

exports.getTableExpiry = (req, res) => {
    try {
        res.set('Cache-Control', 'public, max-age=86400');
        
        let startTimer = Date.now();
        const symbol = req.params.symbol.toUpperCase();
        const exchange = req.params.exchange;
        let expiryDates = [];
        const expiry =  stockExpiryMap.get(exchange+'_'+symbol);
        let currentDate = new Date();

        expiry.sort((a,b)=> {return new Date(a) - new Date(b)})
        const firstDate = new Date(expiry[0])
        currentDate.setDate(1)
        if(firstDate.getMonth() != currentDate.getMonth()){
           currentDate.setMonth(currentDate.getMonth()+1)
        }

        const currentYear = currentDate.getFullYear();
        const futureDate = new Date( new Date(currentDate).setMonth(currentDate.getMonth() + 2));
        const futureYear = futureDate.getFullYear();

        let expTime = '23:50';
        // if(exchange == 'NSEFO'){
        //     expTime = process.env.NSEFO_EXP_TIME;
        // }
        // else if(exchange == 'NSECD'){
        //     expTime = process.env.NSECD_EXP_TIME;
        // }
        // else if(exchange == 'MCX'){
        //     expTime = process.env.MCX_EXP_TIME;
        // }else if(exchange == 'BSEFO'){
        //     expTime = process.env.BSEFO_EXP_TIME;
        // }else if(exchange == 'BSECM'){
        //     expTime = process.env.BSECM_EXP_TIME;
        // }
        let hr = +expTime.split(':')[0];
        let min = +expTime.split(':')[1];
        expiry.forEach(date => {
            const expiryDate = new Date(date);
            expiryDate.setHours(hr);
            expiryDate.setMinutes(min);
            
            let dateMon = (new Date(date).getMonth()+1);
            let dateYear = new Date(date).getFullYear();
            
            if (currentYear != futureYear && expiryDate > new Date()){
                if(dateMon >= (currentDate.getMonth()+1) && (dateYear == currentYear) || dateMon <= (futureDate.getMonth()+1) && (dateYear == futureYear)) {
                    // console.log('if currentYear != futureYear: ',dateMon, (futureDate.getMonth()+1), dateYear, currentYear);
                    expiryDates.push(date);
                }
            }
            // if (expiryDate > new Date() && new Date(date) <= futureDate) 
            if (currentYear == futureYear && expiryDate > new Date()){
                if(dateMon <= (futureDate.getMonth()+1) && (dateYear == currentYear)) {
                    // console.log('if currentYear == futureYear: ',dateMon, (futureDate.getMonth()+1), dateYear, currentYear);
                    expiryDates.push(date);
                }
            }
        });
        // expiry.forEach(date => {
        //     const expiryDate = new Date(date);
        //     expiryDate.setHours(15);
        //     expiryDate.setMinutes(30);
        //     if (expiryDate > new Date() && new Date(date) < futureDate) 
        //         expiryDates.push(date);
        // });

        let endTimer = Date.now();
        if(env != 'prod') console.log(`[TABLE_EXPIRY_API_TIMER ${getLogTime()}] Total time: ${(endTimer - startTimer)/1000}s`) 

        if(!expiryDates) {
            errLog('getTableExpiry : symbol: '+symbol + ', exchange: '+exchange);
            errLog('expiry arr: '+expiry);
            errLog('expiryDates: '+expiryDates);
        }
        incrementApiErrors('/api/tableexpiry/', 'GET_200')
        res.status(200).json({
        data: expiryDates
        });
    } catch (e) {
        errLog("Error occured in exports.getTableExpiry : "+ e);
    }
    
}

exports.getTradeInfo = (req, res) => {
    incrementApiErrors('/api/tradeInfo/', 'GET_200')
    res.set('Cache-Control', 'public, max-age=86400');
    let exchange = req.params.exchange;
    const token = req.params.token;
    const exchToken = req.params.token;
    let name;
    let type;
    let strike;
    let lotSize;
    if(exchange== "NSEFO"){
        exchange ='NFO';
    }else if(exchange== "BSEFO"){
        exchange = 'BFO';
    }else if(exchange== "NSECM"){
        exchange = 'NSE';
    }else if(exchange== "BSECM"){
        exchange = 'BSE';
    }else if(exchange == 'MCX'){
        exchange = 'MCX';
    }
   
    // if(!instrumentToken)res.status(200).json()
    // console.log(instrumentToken,"instruement token");
    // const tempRow = stockMap.get(exchange+'_'+instrumentToken);
    let tempRow = stockObj[exchange+'_'+exchToken]
    
    if(!tempRow) res.status(200).json(
     )
    //  if(exchange == 'NFO' || exchange == 'NSECD' || exchange == 'BFO'){
        name = tempRow.name;
        type = tempRow.option.replace(/(\r\n|\n|\r)/gm, '');
        strike = +tempRow.strike;
        lotSize = +tempRow.lotSize;
    //  }if(exchange == 'NSECM' || exchange == 'BSECM'){
    //     name = tempRow[1];
    //     lotSize = +tempRow[5];
    //  }
    
    const date= getCustomDate(tempRow.expiry).day;
    const month= getCustomDate(tempRow.expiry).month;
    const year = getCustomDate(tempRow.expiry).year;
    const expiry= getCustomDate(tempRow.expiry).fullDate;
    const tickSize = 0.05;
    const multiplier = tempRow.multiplier ? +tempRow.multiplier : undefined;
    const pnlMultiplier = tempRow.pnlMultiplier ? +tempRow.pnlMultiplier : undefined;
    const exchgToken = +tempRow.token;
    const freezeQty = +tempRow.MaxTradeQty;

    res.status(200).json(
       {
        name,
        type,
        date,
        month,
        year,
        expiry,
        strike,
        tickSize,
        multiplier,
        pnlMultiplier,
        lotSize,
        exchgToken,
        freezeQty
        }
    )
}
exports.getTradeTickSize = (req,res)=>{
    try {
        incrementApiErrors('/api/tradeTickSize/', 'GET_200')
        res.set('Cache-Control', 'public, max-age=86400');
        const exchange = req.params.exchange;
        const token = req.params.token;
        const tempRow = stockMap.get(exchange+'_'+token);
        const tickSize= '0.05'; //tempRow[6];
        return tickSize
    } catch (error) {
        errLog("Error occured in getTickSize stock-controller: "+ e);
        
    }
    
}
//13-10-2022
exports.checkFIOI = (req, res) => {
    try {
       // if(env != 'prod') console.log(req.params.token);
        let row = stockMap.get(req.params.tokenFO);
        let exchange = (req.params.tokenFO).split('_');
        let instType;
        if(row){
         if(row[2] == 'FUTIDX' || row[2] == 'IF'){
           instType = 'FI'; 
         }else if(row[2] == 'FUTSTK' || row[2] == 'SF'){
           instType = 'FS'
         }else if(row[2] == 'OPTIDX' || row[2] == 'IO'){
            instType = 'OI'
          }else if(row[2] == 'OPTSTK' || row[2] == 'SO'){
            instType = 'OS'
          }
            //let exchg = row[10];
            let FIOI = 0;
            if(instType == 'FI' || instType == 'OI' || exchange[0] == 'NSE-FX' || exchange[0] == 'MCX-CM'){ //NSECD = 'NSE-FX' , MCX = MCX-CM
                FIOI = 1;
            }
            incrementApiErrors('/api/checkFIOI/', 'GET_200')

            res.status(200).json({
                Flag: FIOI
            }) 
        }
        else{
            incrementApiErrors('/api/checkFIOI/', 'GET_404')
            res.status(404).json({
                error: "Something went wrong, token not defined"
            })
            errLog("Error occured in exports.checkFIOI : token not defined");
        }
    } catch (e) {
        errLog("Error occured in exports.checkFIOI : "+ e);
    }
    
}

exports.infoLogWriter = (req, res) => {
    try {
        infoLog(req.body.path, req.body.evt, req.body.msg);
        res.status(200).json({
           data: 1
        }); 
    } catch (e) {
        errLog("Error occured in exports.infoLogWriter : "+ e);
    }
    
}

exports.errLogWriter = (req, res) => {
    try {
        errLog(req.body.message);
        res.status(200).json({
           data: 1
        }); 
    } catch (e) {
        errLog("Error occured in exports.errLogWriter : "+ e);
    }
    
}


/**
 * @description  Loads allowed NSE and BSE series from xlsx file for price alert filtering.
 *              Reads from 'Neo-Scrip-Info-Series-NSE-BSE-CM.xlsx' and ensures 'EQ' series is always included.
 *              Falls back to hardcoded series sets if xlsx read fails.
 * @returns {{ nseSeries: Set<string>, bseSeries: Set<string> }} Object containing NSE and BSE allowed series as Sets.
 */
function loadAllowedSeries() {

    const fallbackNSE = new Set([
        'EQ', 'SG', 'MF', 'GB', 'N6', 'N1', 'GS', 'AU', 'ZI', 'N8', 'N3', 'N0', 'YI', 'BW', 'Z9', 'NN', 'N7', 'ZS',
        'BE', 'N5', 'AK', 'Y0', 'N2', 'N9', 'NA', 'NS', 'NI', 'NC', 'ZR', 'NM', 'NX', 'ZK', 'NB', 'ND', 'SF', 'YV',
        'Z5', 'NL', 'AV', 'NF', 'BS', 'BR', 'AZ', 'ZZ', 'N4', 'NR', 'NY', 'YY', 'NK', 'AM', 'BX', 'YG', 'YL', 'NE',
        'SM', 'BZ', 'ST', 'NW', 'AN', 'TB', 'NO', 'NJ', 'Z8', 'Y1', 'NG', 'E1', 'YA', 'YW', 'ZN', 'NP', 'Z0', 'YP',
        'Y9', 'YB', 'YT', 'YD', 'Y2', 'NQ', 'BC', 'NV', 'ZQ', 'YJ', 'YZ', 'NH', 'YH', 'Z3', 'Z2', 'ZT', 'Z7', 'ZJ',
        'ZM', 'IV', 'YX', 'Z6', 'NT', 'BU', 'BA', 'YC', 'NU', 'ZH', 'Y3', 'AL', 'YS', 'IT', 'Y6', 'AX', 'YQ', 'YK',
        'YR', 'ZC', 'P1', 'NZ', 'ZF', 'Z1', 'YU', 'ZY', 'YM', 'W1', 'AY', 'Z4', 'ZG', 'ZL', 'ZO', 'Y7', 'Y8', 'BV',
        'AW', 'SZ', 'D1', 'ZP', 'RR', 'Y4', 'Y5'
    ]);

    const fallbackBSE = new Set([
        'A', 'B', 'E', 'F', 'G', 'IF', 'M', 'MS', 'MT', 'P', 'R', 'T', 'TS', 'X', 'XT', 'Y', 'Z', 'ZP'
    ]);

    try {
        const xlsxPath = `${priceAlertAllowedSeriesPath}Neo-Scrip-Info-Series-NSE-BSE-CM.xlsx`;
        if(env != 'prod') console.log(`[FILE ${getLogTime()}] ${xlsxPath}`);
        const workbook = XLSX.readFile(xlsxPath);


        const nseSeries = new Set();
        const nseSheetName = workbook.SheetNames.find(s => s.toLowerCase().trim() == 'nse series');
        const nseSheet = workbook.Sheets[nseSheetName];
        const nseData = XLSX.utils.sheet_to_json(nseSheet, { header: 1 });


        nseData.forEach((row, index) => {
            if (index === 0) return;
            const series = row[0]?.toString().trim();
            if (series) nseSeries.add(series);
        });

        const bseSeries = new Set();
        const bseSheetName = workbook.SheetNames.find(s => s.toLowerCase().trim() == 'bse series');
        const bseSheet = workbook.Sheets[bseSheetName];         
        const bseData = XLSX.utils.sheet_to_json(bseSheet, { header: 1 });


        bseData.forEach((row, index) => {
            if (index === 0) return;
            const series = row[0]?.toString().trim();
            if (series) bseSeries.add(series);
        });




        if(env != 'prod') console.log(`[SERIES ${getLogTime()}] Loaded NSE series: ${nseSeries.size}, BSE series: ${bseSeries.size}`);


        if(env == 'prod'){
            console.log(`[Read SERIES] NSE: ${nseSeries.size}, BSE: ${bseSeries.size}`);
            errLog(`[Read SERIES] NSE: ${nseSeries.size}, BSE: ${bseSeries.size}`);
        }

        // add in health monitoring log
        latestDateIndexFileRead = fs.statSync(xlsxPath).mtime;
        FileReadDetails['PRICEALERT_ALLOWED_SERIES'].File = xlsxPath;
        FileReadDetails['PRICEALERT_ALLOWED_SERIES'].Count = nseSeries.size + bseSeries.size;
        FileReadDetails['PRICEALERT_ALLOWED_SERIES'].LastModified = formatDate(latestDateIndexFileRead);


        return { nseSeries, bseSeries };


    } catch (e) {
        errLog(`[SERIES] Failed to load series from xlsx: ${e.message}. Using fallback.`);
        console.error(`[SERIES] Failed to load series from xlsx: ${e.message}. Using fallback.`);
        return { nseSeries: fallbackNSE, bseSeries: fallbackBSE };
    }
};

let eqScriptDataByNSESymbol = new Map();
let eqScriptDataByBSESymbol = new Map();
let eqScriptDataByCompanyName = new Map();
let cmSymbolsTokenToFullName = new Map();

exports.getEQScriptFromNeo = async (req, res) => {
    try {
        res.set('Cache-Control', 'public, max-age=86400');
        const cacheposition = req.params.cacheposition;
        const token = +req.params.cachepositiontoken;
        const exchange = req.params.exchange;

        if (exchange === 'MCX') {
            const mcxContract = stockObj[`MCX_${token}`];
            return res.status(200).json({
                data: mcxContract ? [{
                    CompanyName: mcxContract.fname,
                    Symbol: mcxContract.name,
                    Token: mcxContract.token,
                    co_code: mcxContract.token
                }] : []
            });
        }
        if(EQScriptData.length == 0) {
            errLog("Error occured in exports.getEQScriptFromNeo : EQScriptData is empty");
            return res.status(503).json({
                error: "EQ script cache unavailable. Please retry."
            })
        }
        let symbolEQScriptData = [];
        let symbolName;
        let exchge_symbol = Object.keys(cmSymbols).find(k => k.split('_')[1] === cacheposition);
        let fullName = cmSymbols[exchge_symbol].eqScriptFullName;
        if(token<0){
            if(cmSymbolsTokenToFullName.size == 0) {
                rebuildCmSymbolsTokenToFullNameIndex();
            }
            let fullName = cmSymbolsTokenToFullName.get(cacheposition);
            if(!fullName) {
                rebuildCmSymbolsTokenToFullNameIndex();
                fullName = cmSymbolsTokenToFullName.get(cacheposition);
            }
            symbolEQScriptData = fullName ? (eqScriptDataByCompanyName.get(fullName.toLowerCase()) || []) : [];
        }else{
            if(exchange === 'NSE'){
                symbolEQScriptData = eqScriptDataByNSESymbol.get(cacheposition.toUpperCase()) || [];
            }else if(exchange === 'BSE'){
                symbolEQScriptData = eqScriptDataByBSESymbol.get(cacheposition.toUpperCase()) || [];
            }
        }
        res.status(200).json({
            data: symbolEQScriptData,
        });
    } catch (e) {
        errLog("Error occured in exports.getEQScriptFromNeo : " + e);
        res.status(500).json({ error: e.message });
    }
};

async function getEqScriptData() {
    try{
        let response = await fetch(`${eqScriptEndpoint}`); 
        let data = await response.json();
        if (data.status !== "SUCCESS") {
            // console.log(`[Read EQ API] entries FAILED:${EQScriptData.length}`);
            console.log(`\x1b[31m[Read EQ API] entries FAILED: ${EQScriptData.length}\x1b[0m`);
            errLog(`[Read EQ API] entries FAILED: ${EQScriptData.length}`);
            let data1 = await readEQScriptDataFromFile();
            setEQScriptDataCache(data1?.result?.companymasterlist?.companymaster);
        } else {
            setEQScriptDataCache(data?.result?.companymasterlist?.companymaster);
            console.log(`\x1b[32m[Read EQ API] entries SUCCESS: ${EQScriptData.length}\x1b[0m`);
            errLog(`[Read EQ API] entries SUCCESS: ${EQScriptData.length}`);
            // console.log(`[Read EQ API] entries SUCCESS:${EQScriptData.length}`);
        }
    } catch (e) {
        errLog("Error occured in getEqScriptData : " + e);
        console.log(`\x1b[31m[Read EQ API] entries FAILED: ${EQScriptData.length}\x1b[0m`);
        let data1 = await readEQScriptDataFromFile();
        setEQScriptDataCache(data1?.result?.companymasterlist?.companymaster);
    }
    
}
getEqScriptData();

function setEQScriptDataCache(companyMaster) {
    try {
        EQScriptData = Array.isArray(companyMaster) ? companyMaster : [];
        buildEQScriptDataIndexes();
    } catch (error) {
        errLog("Error occured in setEQScriptDataCache : " + error);
    }
}

function buildEQScriptDataIndexes() {
    try {
        eqScriptDataByNSESymbol = new Map();
        eqScriptDataByBSESymbol = new Map();
        eqScriptDataByCompanyName = new Map();

        EQScriptData.forEach((item) => {
            const nseSymbol = item?.NSESymbol?.toUpperCase();
            const bseSymbol = item?.BSESymbol?.toUpperCase();
            const companyName = item?.CompanyName?.toLowerCase();

            if(nseSymbol) {
                if(!eqScriptDataByNSESymbol.has(nseSymbol)) eqScriptDataByNSESymbol.set(nseSymbol, []);
                eqScriptDataByNSESymbol.get(nseSymbol).push(item);
            }

            if(bseSymbol) {
                if(!eqScriptDataByBSESymbol.has(bseSymbol)) eqScriptDataByBSESymbol.set(bseSymbol, []);
                eqScriptDataByBSESymbol.get(bseSymbol).push(item);
            }

            if(companyName) {
                if(!eqScriptDataByCompanyName.has(companyName)) eqScriptDataByCompanyName.set(companyName, []);
                eqScriptDataByCompanyName.get(companyName).push(item);
            }
        });
    } catch (error) {
        errLog("Error occured in buildEQScriptDataIndexes : " + error);
    }
}

function rebuildCmSymbolsTokenToFullNameIndex() {
    try {
        cmSymbolsTokenToFullName = new Map();

        Object.keys(cmSymbols).forEach((key) => {
            const keyParts = key.split('_');
            if(keyParts.length < 2) return;
            const token = keyParts[1];
            const fullName = cmSymbols[key]?.eqScriptFullName;

            if(token && fullName) {
                cmSymbolsTokenToFullName.set(token, fullName);
            }
        });
    } catch (error) {
        errLog("Error occured in rebuildCmSymbolsTokenToFullNameIndex : " + error);
    }
}

function isAllowedBseSeries(series, symbol) {
    const normalizedSeries = (series || '').toUpperCase();
    const normalizedSymbol = (symbol || '').toUpperCase();

    if (!normalizedSeries) return false;

    // EQ should only be allowed for BSE symbols present in indexToken.csv
    if (normalizedSeries == 'EQ') {
        return bseIndexTokenSymbols.has(normalizedSymbol);
    }

    return BSE_ALLOWED_SERIES.has(normalizedSeries);
};

function readEQScriptDataFromFile() {
    try{
        const EqScriptJsonPath = `${contractPathIndex}/EQScriptData.json`;
        let EQScriptDataFromJSON= {};
        if (fs.existsSync(EqScriptJsonPath)) {
            const fileContent = fs.readFileSync(EqScriptJsonPath, 'utf8');
            try {
                EQScriptDataFromJSON = JSON.parse(fileContent);
                console.log(`[Read EQ JSON file] entries SUCCESS: ${EQScriptDataFromJSON.result.companymasterlist.companymaster.length}`);
                errLog(`[Read EQ JSON file] entries SUCCESS: ${EQScriptDataFromJSON.result.companymasterlist.companymaster.length}`);
            } catch (parseError) {
                EQScriptDataFromJSON = {};
                console.log(`[Read EQ JSON file] entries FAILED`);
                errLog("Error occured in readEQScriptDataFromFile : [Read EQ JSON file] entries FAILED");
            }
        }
        return EQScriptDataFromJSON;
    } catch (e) {
        errLog("Error occured in readEQScriptDataFromFile : " + e);
    }
}
function convertTo12Hour(time24) {
  try {
    const [hour, minute , second] = time24.split(':').map(Number);
    const ampm = hour >= 12 ? 'PM' : 'AM';
    const hour12 = hour % 12 || 12;
    //if(second == undefined) 
      return `${hour12.toString().padStart(2, '0')}:${minute.toString().padStart(2, '0')} ${ampm}`;
    //else return `${hour12}:${minute.toString().padStart(2, '0')}:${second.toString().padStart(2, '0')} ${ampm}`
  } catch (error) {
    errLog('error in convertTo12Hour '+ error)
  }
    
};
