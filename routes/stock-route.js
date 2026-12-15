const express = require('express');
const controller = require('../controllers/stock-controller');

const router  = express.Router();

let date = new Date();
let year = date.getFullYear();
let monthIndex = date.getMonth() + 1;
if (monthIndex < 10) monthIndex = '0' + monthIndex;
let day = date.getDate();
if (day < 10) day = '0' + day;
let hour = date.getHours();
if (hour < 10) hour = '0' + hour;
let cacheVersionPath = `${year}${monthIndex}${day}${hour}`

router.route('/health').get(controller.health);

router.route('/').get(controller.home);
router.route('/alert/').get(controller.alertHome);
router.route('/insta').get(controller.instaHome);//27-06-2023 prajakta
router.route('/strategybot').get(controller.strategybotHome);
router.route(`/api/${cacheVersionPath}/allTrades/`).get(controller.allTrades); //updated allTrades path with cacheVersionPath 5/4/2024 [parth]
router.route(`/api/${cacheVersionPath}/serveCashSymbolsForLiteSearch/`).get(controller.serveCashSymbolsForLiteSearch);
router.route(`/api/cmSymbols/`).get(controller.cmSymbols);
router.route(`/api/getEQScriptFromNeo/:cacheposition/:cachepositiontoken/:exchange/`).get(controller.getEQScriptFromNeo);
router.route(`/api/getGifs/:gifnum`).get(controller.getGifs);
router.route(`/api/getdayoffs/`).get(controller.getDayOffs);
// router.route('/api/sbSymbolList/').get(controller.sbSymbolList); //11-06-2024 prajakta to show same symbols as insta in search
router.route('/api/getStockMap/:token').get(controller.getStockMap);
router.route('/api/expiry/:symbol/:exchange/').get(controller.getAllExpiry);
router.route('/api/tableexpiry/:symbol/:exchange').get(controller.getTableExpiry);
// for positions only we use trade info
router.route('/api/tradeInfo/:token/:exchange').get(controller.getTradeInfo); //26-06-2023 prajakta
router.route('/api/tradeTickSize/:token/:exchange').get(controller.getTradeTickSize); //12-07-2023 prajakta
router.route('/api/checkFIOI/:tokenFO').get(controller.checkFIOI); //13-10-2022
router.route('/api/tabledata/:symbol/:exchange/:expiry/:ltp/:aboveAtm/:belowAtm').get(controller.getTableData);
router.route('/api/futtabledata/:symbol/:exchange/').get(controller.getFUTTableData); //10-11-2022 parth
router.route('/api/ocStockSymbols/').get(controller.getOCstockSymbols);
router.route('/api/errWriteLogs/').post(controller.errLogWriter);
router.route('/api/infoWriteLogs/').post(controller.infoLogWriter);

// router.route('/api/decodeJWT/:jwttoken').get(controller.decodeJWT); 
router.route('/api/newJwt/:jwtToken').get(controller.decodeNewJWT);

router.route('/*').get(controller.sessiontimeout); //session timeout for invalid routes 5/4/2024[parth]

module.exports = router;