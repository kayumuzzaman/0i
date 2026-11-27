/* Chapter 27 calculator: how long a stolen worker credential keeps working, and how many rotations or
   renewals a year keep credentials fresh. The markup carries the numbers for the default inputs. */
(function () {
  'use strict';
  var H = window.BOOK_HELPERS;
  if (!H) return;
  var DAY = 86400, YEAR_MIN = 525600;
  Array.prototype.forEach.call(document.querySelectorAll('.widget[data-widget="secret-exposure"]'), function (root) {
    H.bind(root, function () {
      var workers = H.val(root, 'workers'), cred = H.val(root, 'cred'), days = H.val(root, 'days'),
          minutes = H.val(root, 'minutes'), detect = H.val(root, 'detect');
      if (!(workers >= 1 && workers <= 10000 && days >= 1 && days <= 3650 && minutes >= 10 && minutes <= 1440 && detect >= 0 && detect <= 3650)) {
        H.out(root, 'window', 'n/a'); H.out(root, 'rotations', 'n/a'); H.out(root, 'renewals', 'n/a');
        H.out(root, 'verdict', 'Enter 1 to 10,000 workers, a rotation interval of 1 to 3,650 days, a token lifetime of 10 to 1,440 minutes (the Kubernetes minimum is 10), and a detection time of 0 to 3,650 days.');
        return;
      }
      var windowS, rotations, renewals, verdict;
      if (cred === 0) {
        windowS = detect * DAY; rotations = 0; renewals = 0;
        verdict = 'A secret that is never rotated works for as long as nobody notices the leak: here ' + (detect ? H.duration(windowS) : 'until you act') +
          ', plus the time an emergency rotation takes. No routine work, and no limit.';
      } else if (cred === 1) {
        windowS = Math.min(days, detect) * DAY; rotations = Math.round(workers * 365 / days); renewals = 0;
        verdict = 'Rotation caps the window at the shorter of the rotation interval and the time to notice a leak: here ' + (windowS ? H.duration(windowS) : 'no time at all') +
          '. It costs ' + rotations.toLocaleString('en-US') + ' secret changes a year, each a chance to break a worker if done by hand.';
      } else {
        windowS = Math.min(minutes * 60, detect * DAY); rotations = 0; renewals = workers * YEAR_MIN / (0.8 * minutes);
        verdict = 'A stolen workload token stops working within ' + (windowS ? H.duration(windowS) : 'no time at all') +
          ', whether or not anyone notices. The platform renews tokens on its own at 80% of their lifetime; nobody rotates anything.';
      }
      H.out(root, 'window', windowS ? H.duration(windowS) : 'none');
      H.out(root, 'rotations', rotations.toLocaleString('en-US'));
      H.out(root, 'renewals', renewals ? H.compact(renewals) : '0');
      H.out(root, 'verdict', verdict);
    });
  });
})();
