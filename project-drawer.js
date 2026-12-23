(() => {
  const dialog = document.getElementById('projects-dialog');
  document.getElementById('projects-trigger').addEventListener('click', () => dialog.showModal());
  for (const link of dialog.querySelectorAll('.projects-nav a')) {
    const section = document.getElementById(link.hash.slice(1));
    link.addEventListener('click', event => {
      event.preventDefault();
      section.scrollIntoView({block: 'start'});
      section.querySelector('h3').focus({preventScroll: true});
    });
    section.querySelector('h3').tabIndex = -1;
  }
  if (!('closedBy' in dialog)) {
    dialog.addEventListener('click', event => {
      if (event.target === dialog && event.clientX > dialog.getBoundingClientRect().right) dialog.close();
    });
  }
})();
