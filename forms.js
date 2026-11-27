const note = document.querySelector('#note');
const count = document.querySelector('#note-count');

if (note && count) {
    function showRemaining() {
        count.textContent = `${note.maxLength - note.value.length} characters remaining`;
    }
    note.addEventListener('input', showRemaining);
    showRemaining();
}
