def print_board(board):
    for row in range(0, 9, 3):
        print(f" {board[row]} | {board[row + 1]} | {board[row + 2]} ")
        if row < 6:
            print("---+---+---")


def check_winner(board):
    wins = [
        (0, 1, 2), (3, 4, 5), (6, 7, 8),
        (0, 3, 6), (1, 4, 7), (2, 5, 8),
        (0, 4, 8), (2, 4, 6),
    ]
    for a, b, c in wins:
        if board[a] == board[b] == board[c] and board[a] != " ":
            return board[a]
    if " " not in board:
        return "DRAW"
    return None


def main():
    board = [" "] * 9
    player = "X"
    while True:
        print_board(board)
        move = input(f"Player {player}, choose 1-9: ").strip()
        if not move.isdigit():
            continue
        idx = int(move) - 1
        if idx < 0 or idx > 8 or board[idx] != " ":
            print("Invalid move")
            continue
        board[idx] = player
        winner = check_winner(board)
        if winner:
            print_board(board)
            print("Draw!" if winner == "DRAW" else f"Winner: {winner}")
            break
        player = "O" if player == "X" else "X"


if __name__ == "__main__":
    main()
