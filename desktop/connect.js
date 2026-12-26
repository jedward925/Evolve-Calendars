const input = document.getElementById('address');
const message = document.getElementById('message');
input.value = new URLSearchParams(location.search).get('now') ?? '';
const go = async (address) => {
  message.textContent = 'Connecting…';
  message.textContent = (await window.calendar.connect(address)) || '';
};
document.getElementById('form').addEventListener('submit', (e) => {
  e.preventDefault();
  if (input.value.trim()) go(input.value);
});
document.getElementById('local').addEventListener('click', () => go(''));
