// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: MIT-0

import * as chai from 'chai';
import { mockClient } from 'aws-sdk-client-mock';
import { ConditionalCheckFailedException, DynamoDBClient, PutItemCommand } from '@aws-sdk/client-dynamodb';

const expect = chai.expect;

import {handler} from '../index';

interface Book {
  isbn: string;
  title: string;
  year: number;
  author: string;
  publisher: string;
  rating: number;
  pages: number;
};

describe('create book tests', () => {
  const dynamoDbMock = mockClient(DynamoDBClient);

  beforeEach(() => {
    dynamoDbMock.reset();
  });

  it('should put a book into DynamoDB with a conditional write', async () => {
    // arrange
    dynamoDbMock.on(PutItemCommand).resolves({});

    const book = buildBook();
    const event = {body: JSON.stringify(book)};

    // act
    const response = await handler(event);

    // assert
    expect(dynamoDbMock.commandCalls(PutItemCommand, {
      TableName: 'books',
      Item: {
          isbn: {S: book.isbn},
          title: {S: book.title},
          year: {N: book.year.toString()},
          author: {S: book.author},
          publisher: {S: book.publisher},
          rating: {N: book.rating.toString()},
          pages: {N: book.pages.toString()},
          status: {S: 'AVAILABLE'},
          version: {N: '0'}
      },
      ConditionExpression: 'attribute_not_exists(isbn)'
    })).to.have.length(1);
    expect(response).to.deep.equal({
      statusCode: 201,
      headers: {'Content-Type': 'application/json'},
      body: ""
    });
  });

  it('should normalize a hyphenated ISBN before storing', async () => {
    // arrange
    dynamoDbMock.on(PutItemCommand).resolves({});

    const book = {...buildBook(), isbn: '978-0-262-03384-8'};
    const event = {body: JSON.stringify(book)};

    // act
    const response = await handler(event);

    // assert
    expect(dynamoDbMock.commandCalls(PutItemCommand, {
      TableName: 'books',
      Item: {
          isbn: {S: '9780262033848'},
          title: {S: book.title},
          year: {N: book.year.toString()},
          author: {S: book.author},
          publisher: {S: book.publisher},
          rating: {N: book.rating.toString()},
          pages: {N: book.pages.toString()},
          status: {S: 'AVAILABLE'},
          version: {N: '0'}
      },
      ConditionExpression: 'attribute_not_exists(isbn)'
    })).to.have.length(1);
    expect(response.statusCode).to.equal(201);
  });

  it('should return 400 when isbn is missing', async () => {
    // arrange
    dynamoDbMock.on(PutItemCommand).resolves({});

    const {isbn, ...bookWithoutIsbn} = buildBook();
    const event = {body: JSON.stringify(bookWithoutIsbn)};

    // act
    const response = await handler(event);

    // assert
    expect(dynamoDbMock.commandCalls(PutItemCommand)).to.have.length(0);
    expect(response.statusCode).to.equal(400);
    expect(response.headers).to.deep.equal({'Content-Type': 'application/json'});
    expect(JSON.parse(response.body)).to.have.property('message');
  });

  it('should return 400 when isbn is not a string', async () => {
    // arrange
    dynamoDbMock.on(PutItemCommand).resolves({});

    const book = {...buildBook(), isbn: 9780262033848};
    const event = {body: JSON.stringify(book)};

    // act
    const response = await handler(event);

    // assert
    expect(dynamoDbMock.commandCalls(PutItemCommand)).to.have.length(0);
    expect(response.statusCode).to.equal(400);
  });

  it('should return 400 when isbn is empty or whitespace', async () => {
    // arrange
    dynamoDbMock.on(PutItemCommand).resolves({});

    const book = {...buildBook(), isbn: '   '};
    const event = {body: JSON.stringify(book)};

    // act
    const response = await handler(event);

    // assert
    expect(dynamoDbMock.commandCalls(PutItemCommand)).to.have.length(0);
    expect(response.statusCode).to.equal(400);
  });

  it('should return 400 when isbn is malformed (bad check digit)', async () => {
    // arrange
    dynamoDbMock.on(PutItemCommand).resolves({});

    const book = {...buildBook(), isbn: '9780262033849'};
    const event = {body: JSON.stringify(book)};

    // act
    const response = await handler(event);

    // assert
    expect(dynamoDbMock.commandCalls(PutItemCommand)).to.have.length(0);
    expect(response.statusCode).to.equal(400);
  });

  it('should return 400 when the body is not valid JSON', async () => {
    // arrange
    dynamoDbMock.on(PutItemCommand).resolves({});

    const event = {body: '{not valid json'};

    // act
    const response = await handler(event);

    // assert
    expect(dynamoDbMock.commandCalls(PutItemCommand)).to.have.length(0);
    expect(response.statusCode).to.equal(400);
  });

  it('should return 409 when a book with the same isbn already exists', async () => {
    // arrange
    dynamoDbMock.on(PutItemCommand).rejects(
      new ConditionalCheckFailedException({
        message: 'The conditional request failed',
        $metadata: {}
      })
    );

    const book = buildBook();
    const event = {body: JSON.stringify(book)};

    // act
    const response = await handler(event);

    // assert
    expect(dynamoDbMock.commandCalls(PutItemCommand)).to.have.length(1);
    expect(response.statusCode).to.equal(409);
    expect(response.headers).to.deep.equal({'Content-Type': 'application/json'});
    expect(JSON.parse(response.body)).to.have.property('message');
  });

  it('should return 500 if call to DynamoDB fails for another reason', async () => {
    // arrange
    dynamoDbMock.on(PutItemCommand).rejects('Error');

    const book = buildBook();
    const event = {body: JSON.stringify(book)};

    // act
    const response = await handler(event);

    // assert
    expect(dynamoDbMock.commandCalls(PutItemCommand, {
      TableName: 'books',
      Item: {
          isbn: {S: book.isbn},
          title: {S: book.title},
          year: {N: book.year.toString()},
          author: {S: book.author},
          publisher: {S: book.publisher},
          rating: {N: book.rating.toString()},
          pages: {N: book.pages.toString()},
          status: {S: 'AVAILABLE'},
          version: {N: '0'}
      },
      ConditionExpression: 'attribute_not_exists(isbn)'
    })).to.have.length(1);
    expect(response).to.deep.equal({
      statusCode: 500,
      headers: {},
      body: ''
    });
  });

  function buildBook(): Book {
    return {
      isbn: '9780262033848',
      title: 'foo',
      year: 2000,
      author: 'bar',
      publisher: 'baz',
      rating: 1,
      pages: 100
    };
  }

});
